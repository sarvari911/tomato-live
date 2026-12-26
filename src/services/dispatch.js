const { getDb, queryAll, queryOne } = require('../config/db');
const { Order } = require('../models/order');
const { Rider } = require('../models/rider');
const geo = require('../config/geo');

const RADIUS_KM = parseFloat(process.env.DISPATCH_RADIUS_KM || '3');
const OFFER_TIMEOUT_SECONDS = parseInt(process.env.OFFER_TIMEOUT_SECONDS || '30', 10);

function createOffer(orderId, riderId) {
  const db = getDb();
  const { v4: uuidv4 } = require('uuid');
  const id = uuidv4();
  const expiresAt = new Date(Date.now() + OFFER_TIMEOUT_SECONDS * 1000).toISOString();

  const stmt = db.prepare(`
    INSERT INTO order_offers (id, order_id, rider_id, status, offered_at, expires_at)
    VALUES (?, ?, ?, 'pending', datetime('now'), ?)
  `);
  stmt.bind([id, orderId, riderId, expiresAt]);
  stmt.step();
  stmt.free();

  return { offerId: id, orderId, riderId, expiresAt };
}

function expireStaleOffers() {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`UPDATE order_offers SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`);
  stmt.bind([now]);
  stmt.step();
  stmt.free();
}

function findNearestAvailableRider(order) {
  if (!order.pickup_lat || !order.pickup_lng) return null;

  const radius = parseFloat(process.env.DISPATCH_RADIUS_KM || '3');
  const nearby = geo.findNearbyRiders(order.pickup_lat, order.pickup_lng, radius, 50);

  for (const candidate of nearby) {
    const rider = Rider.findById(candidate.riderId);
    if (!rider) continue;
    if (rider.status !== 'online') continue;
    if (rider.current_load >= rider.capacity) continue;

    return { rider, distanceKm: candidate.distanceKm };
  }

  return null;
}

function assignNearestRider(orderId) {
  const order = Order.findById(orderId);
  if (!order) return null;
  if (order.status !== 'READY') return null;
  if (order.rider_id) return null;

  const nearest = findNearestAvailableRider(order);
  if (!nearest) return null;

  const { rider } = nearest;

  const db = getDb();
  let result;
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = Order.findById(orderId);
    if (!current || current.status !== 'READY' || current.rider_id) {
      db.exec('ROLLBACK');
      return null;
    }

    const currentRider = Rider.findById(rider.id);
    if (!currentRider || currentRider.status !== 'online' || currentRider.current_load >= currentRider.capacity) {
      db.exec('ROLLBACK');
      return null;
    }

    const assignStmt = db.prepare(
      `UPDATE orders SET rider_id = ?, status = 'ACCEPTED', accepted_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND rider_id IS NULL AND status = 'READY'`
    );
    assignStmt.bind([rider.id, orderId]);
    const assignResult = { changes: assignStmt.changes() };
    assignStmt.step();
    assignStmt.free();

    if (assignResult.changes === 0) {
      db.exec('ROLLBACK');
      return null;
    }

    const loadStmt = db.prepare('UPDATE riders SET current_load = current_load + 1 WHERE id = ?');
    loadStmt.bind([rider.id]);
    loadStmt.step();
    loadStmt.free();

    const { v4: uuidv4 } = require('uuid');
    const offerId = uuidv4();
    const expiresAt = new Date(Date.now() + OFFER_TIMEOUT_SECONDS * 1000).toISOString();
    const offerStmt = db.prepare(
      `INSERT INTO order_offers (id, order_id, rider_id, status, offered_at, expires_at)
       VALUES (?, ?, ?, 'accepted', datetime('now'), ?)`
    );
    offerStmt.bind([offerId, orderId, rider.id, expiresAt]);
    offerStmt.step();
    offerStmt.free();

    db.exec('COMMIT');
    result = { orderId, riderId: rider.id, offerId, distanceKm: nearest.distanceKm };
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  return result;
}

function processReadyOrders() {
  const db = getDb();
  expireStaleOffers();
  const readyOrders = Order.findReadyOrders();
  const results = [];
  for (const order of readyOrders) {
    const result = assignNearestRider(order.id);
    if (result) results.push(result);
  }
  return results;
}

function getRiderOffers(riderId) {
  const db = getDb();
  const rows = queryAll(
    `SELECT oo.id as offer_id, oo.order_id, oo.status, oo.expires_at
     FROM order_offers oo
     WHERE oo.rider_id = ? AND oo.status = 'pending'
     ORDER BY oo.offered_at ASC`,
    [riderId]
  );
  return rows.map((row) => ({
    offer_id: row.offer_id,
    order_id: row.order_id,
    status: row.status,
    expires_at: row.expires_at,
  }));
}

function acceptOffer(offerId, riderId) {
  const db = getDb();
  const offerRow = queryOne('SELECT * FROM order_offers WHERE id = ?', [offerId]);
  if (!offerRow) throw new Error('Offer not found');
  if (offerRow.rider_id !== riderId) throw new Error('Offer not for this rider');
  if (offerRow.status !== 'pending') throw new Error('Offer no longer available');
  if (new Date(offerRow.expires_at) < new Date()) {
    const stmt = db.prepare("UPDATE order_offers SET status = 'expired' WHERE id = ?");
    stmt.bind([offerId]);
    stmt.step();
    stmt.free();
    throw new Error('Offer has expired');
  }

  const order = Order.findById(offerRow.order_id);
  if (!order) throw new Error('Order not found');
  if (order.rider_id && order.rider_id !== riderId) throw new Error('Order already assigned to another rider');

  let result;
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = Order.findById(offerRow.order_id);
    if (current.rider_id && current.rider_id !== riderId) {
      db.exec('ROLLBACK');
      return null;
    }
    const updated = Order.transition(offerRow.order_id, 'ACCEPTED', riderId);
    const offerStmt = db.prepare(
      `UPDATE order_offers SET status = 'accepted', responded_at = datetime('now') WHERE id = ?`
    );
    offerStmt.bind([offerId]);
    offerStmt.step();
    offerStmt.free();
    db.exec('COMMIT');
    result = updated;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  if (!result) throw new Error('Order was assigned to another rider');
  return { success: true, order: result };
}

function rejectOffer(offerId, riderId) {
  const db = getDb();
  const offerRow = queryOne('SELECT * FROM order_offers WHERE id = ?', [offerId]);
  if (!offerRow) throw new Error('Offer not found');
  if (offerRow.rider_id !== riderId) throw new Error('Offer not for this rider');
  const rejectStmt = db.prepare(
    `UPDATE order_offers SET status = 'rejected', responded_at = datetime('now') WHERE id = ? AND status = 'pending'`
  );
  rejectStmt.bind([offerId]);
  rejectStmt.step();
  rejectStmt.free();
  return { success: true };
}

module.exports = { createOffer, expireStaleOffers, findNearestAvailableRider, assignNearestRider, processReadyOrders, getRiderOffers, acceptOffer, rejectOffer, RADIUS_KM, OFFER_TIMEOUT_SECONDS };