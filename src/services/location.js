const { getDb } = require('../config/db');
const geo = require('../config/geo');
const { Rider } = require('../models/rider');

/**
 * Location service - handles rider location pings and geo queries.
 */

function updateRiderLocation(riderId, lat, lng) {
  const db = getDb();
  // Update in-memory geo store
  geo.setRiderLocation(riderId, lat, lng);

  // Persist to history
  const stmt = db.prepare(`
    INSERT INTO rider_location_history (rider_id, lat, lng, recorded_at)
    VALUES (?, ?, ?, datetime('now'))
  `);
  stmt.bind([riderId, lat, lng]);
  stmt.step();
  stmt.free();

  // Ensure rider status is online
  const rider = Rider.findById(riderId);
  if (rider && rider.status !== 'online') {
    Rider.updateStatus(riderId, 'online');
  }

  return { riderId, lat, lng, updatedAt: new Date().toISOString() };
}

function getRiderLocation(riderId) {
  return geo.getRiderLocation(riderId);
}

function findNearbyRiders(lat, lng, radiusKm, limit) {
  return geo.findNearbyRiders(lat, lng, radiusKm, limit);
}

function getOfflineRiders() {
  const offlineIds = geo.getOfflineRiders();
  // Mark them as offline in DB
  for (const riderId of offlineIds) {
    const rider = Rider.findById(riderId);
    if (rider && rider.status === 'online') {
      Rider.updateStatus(riderId, 'offline');
    }
  }
  return offlineIds;
}

function getAllLocations() {
  return geo.getAllLocations();
}

module.exports = {
  updateRiderLocation,
  getRiderLocation,
  findNearbyRiders,
  getOfflineRiders,
  getAllLocations,
};