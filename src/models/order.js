const { getDb, queryAll, queryOne } = require('../config/db');

const ALLOWED_TRANSITIONS = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['READY', 'CANCELLED'],
  READY: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

class Order {
  static create(orderData) {
    const db = getDb();
    const { v4: uuidv4 } = require('uuid');
    const {
      id = `ord_${uuidv4().replace(/-/g, '').substring(0, 16)}`,
      customerId,
      restaurantId,
      total,
      pickupLat,
      pickupLng,
      dropoffLat,
      dropoffLng,
      idempotencyKey,
    } = orderData;

    const stmt = db.prepare(`
      INSERT INTO orders (id, customer_id, restaurant_id, total, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.bind([id, customerId, restaurantId, total, pickupLat, pickupLng, dropoffLat, dropoffLng, idempotencyKey]);
    stmt.step();
    stmt.free();

    return Order.findById(id);
  }

  static findById(id) {
    const db = getDb();
    const row = queryOne('SELECT * FROM orders WHERE id = ?', [id]);
    if (!row) return null;
    return Order._rowToObject(row);
  }

  static findByIdempotencyKey(key) {
    const db = getDb();
    const row = queryOne('SELECT * FROM orders WHERE idempotency_key = ?', [key]);
    if (!row) return null;
    return Order._rowToObject(row);
  }

  static findByCustomer(customerId, limit = 50) {
    const db = getDb();
    const rows = queryAll('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT ?', [customerId, limit]);
    return rows.map(Order._rowToObject);
  }

  static findByRider(riderId, limit = 50) {
    const db = getDb();
    const rows = queryAll('SELECT * FROM orders WHERE rider_id = ? ORDER BY created_at DESC LIMIT ?', [riderId, limit]);
    return rows.map(Order._rowToObject);
  }

  static findByRestaurant(restaurantId, limit = 50) {
    const db = getDb();
    const rows = queryAll('SELECT * FROM orders WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT ?', [restaurantId, limit]);
    return rows.map(Order._rowToObject);
  }

  static findReadyOrders() {
    const db = getDb();
    const rows = queryAll("SELECT * FROM orders WHERE status = 'READY' AND rider_id IS NULL ORDER BY created_at ASC");
    return rows.map(Order._rowToObject);
  }

  static transition(id, newStatus, riderId = null) {
    const db = getDb();
    const order = Order.findById(id);
    if (!order) throw new Error('Order not found');

    const currentStatus = order.status;
    const allowed = ALLOWED_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.includes(newStatus)) {
      throw new Error(`Illegal transition from ${currentStatus} to ${newStatus}`);
    }

    const now = new Date().toISOString();
    const updateFields = ['status = ?', 'updated_at = ?'];
    const updateValues = [newStatus, now];

    if (newStatus === 'ACCEPTED') {
      updateFields.push('accepted_at = ?', 'rider_id = ?');
      updateValues.push(now, riderId);
    } else if (newStatus === 'READY') {
      updateFields.push('ready_at = ?');
      updateValues.push(now);
    } else if (newStatus === 'PICKED_UP') {
      updateFields.push('picked_up_at = ?');
      updateValues.push(now);
    } else if (newStatus === 'DELIVERED') {
      updateFields.push('delivered_at = ?');
      updateValues.push(now);
    } else if (newStatus === 'CANCELLED') {
      updateFields.push('cancelled_at = ?');
      updateValues.push(now);
    }

    const sql = `UPDATE orders SET ${updateFields.join(', ')} WHERE id = ?`;
    const stmt = db.prepare(sql);
    stmt.bind([...updateValues, id]);
    stmt.step();
    stmt.free();

    return Order.findById(id);
  }

  static assignRider(orderId, riderId) {
    const db = getDb();
    const order = Order.findById(orderId);
    if (!order) throw new Error('Order not found');
    if (order.rider_id) throw new Error('Order already assigned to a rider');

    const now = new Date().toISOString();
    const stmt = db.prepare(
      `UPDATE orders SET rider_id = ?, status = 'ACCEPTED', accepted_at = ?, updated_at = ?
       WHERE id = ? AND rider_id IS NULL`
    );
    stmt.bind([riderId, now, now, orderId]);
    const result = { changes: stmt.changes() };
    stmt.step();
    stmt.free();

    if (result.changes === 0) throw new Error('Order already assigned or not found');

    return Order.findById(orderId);
  }

  static updateETA(orderId, etaMinutes) {
    const db = getDb();
    const stmt = db.prepare('UPDATE orders SET eta_minutes = ?, updated_at = datetime("now") WHERE id = ?');
    stmt.bind([etaMinutes, orderId]);
    stmt.step();
    stmt.free();
  }

  static updatePayment(orderId, paymentStatus, paymentId = null) {
    const db = getDb();
    const now = new Date().toISOString();
    if (paymentId) {
      const stmt = db.prepare('UPDATE orders SET payment_status = ?, payment_id = ?, updated_at = ? WHERE id = ?');
      stmt.bind([paymentStatus, paymentId, now, orderId]);
      stmt.step();
      stmt.free();
    } else {
      const stmt = db.prepare('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?');
      stmt.bind([paymentStatus, now, orderId]);
      stmt.step();
      stmt.free();
    }
    return Order.findById(orderId);
  }

  static _rowToObject(row) {
    return {
      id: row.id,
      customer_id: row.customer_id,
      restaurant_id: row.restaurant_id,
      rider_id: row.rider_id,
      status: row.status,
      total: row.total,
      payment_status: row.payment_status,
      payment_id: row.payment_id,
      pickup_lat: row.pickup_lat,
      pickup_lng: row.pickup_lng,
      dropoff_lat: row.dropoff_lat,
      dropoff_lng: row.dropoff_lng,
      eta_minutes: row.eta_minutes,
      idempotency_key: row.idempotency_key,
      created_at: row.created_at,
      updated_at: row.updated_at,
      accepted_at: row.accepted_at,
      ready_at: row.ready_at,
      picked_up_at: row.picked_up_at,
      delivered_at: row.delivered_at,
      cancelled_at: row.cancelled_at,
    };
  }
}

module.exports = { Order, ALLOWED_TRANSITIONS };