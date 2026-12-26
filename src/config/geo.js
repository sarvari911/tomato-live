/**
 * In-memory geo store with Redis GEO-compatible interface.
 * Can be swapped for Redis GEOADD/GEORADIUS in production.
 * Uses a geohash-based spatial index for efficient nearest-rider queries.
 */

const geoHash = require('./geoHash');

// In-memory stores
// riderId -> { lat, lng, updatedAt, riderId }
const riderLocations = new Map();
// geohash prefix -> Set of riderIds
const geoIndex = new Map();

// Offline detection threshold (ms)
const OFFLINE_THRESHOLD_MS = parseInt(process.env.RIDER_OFFLINE_SECONDS || '60', 10) * 1000;

/**
 * Upsert a rider's location.
 * @param {string} riderId
 * @param {number} lat
 * @param {number} lng
 */
function setRiderLocation(riderId, lat, lng) {
  const now = Date.now();
  const existing = riderLocations.get(riderId);
  const hash = geoHash.encode(lat, lng, 7);

  riderLocations.set(riderId, { riderId, lat, lng, updatedAt: now });

  // Remove from old geohash bucket if exists
  if (existing) {
    const oldHash = geoHash.encode(existing.lat, existing.lng, 7);
    const oldBucket = geoIndex.get(oldHash);
    if (oldBucket) {
      oldBucket.delete(riderId);
      if (oldBucket.size === 0) geoIndex.delete(oldHash);
    }
  }

  // Add to new geohash bucket
  if (!geoIndex.has(hash)) geoIndex.set(hash, new Set());
  geoIndex.get(hash).add(riderId);
}

/**
 * Get a rider's location.
 * @param {string} riderId
 * @returns {Object|null}
 */
function getRiderLocation(riderId) {
  const loc = riderLocations.get(riderId);
  if (!loc) return null;
  // Check offline
  if (Date.now() - loc.updatedAt > OFFLINE_THRESHOLD_MS) return null;
  return loc;
}

/**
 * Find nearby riders within radius (km), sorted by distance.
 * @param {number} lat
 * @param {number} lng
 * @param {number} radiusKm
 * @param {number} limit
 * @returns {Array<{riderId, lat, lng, distanceKm, updatedAt}>}
 */
function findNearbyRiders(lat, lng, radiusKm, limit = 50) {
  const results = [];
  const centerHash = geoHash.encode(lat, lng, 7);

  // Search adjacent geohash cells (3x3 grid around center)
  const neighbors = geoHash.neighbors(centerHash);

  const visited = new Set();
  for (const h of [centerHash, ...neighbors]) {
    const bucket = geoIndex.get(h);
    if (!bucket) continue;
    for (const riderId of bucket) {
      if (visited.has(riderId)) continue;
      visited.add(riderId);
      const loc = riderLocations.get(riderId);
      if (!loc) continue;
      // Offline check
      if (Date.now() - loc.updatedAt > OFFLINE_THRESHOLD_MS) continue;
      const dist = haversineDistance(lat, lng, loc.lat, loc.lng);
      if (dist <= radiusKm) {
        results.push({ riderId, lat: loc.lat, lng: loc.lng, distanceKm: dist, updatedAt: loc.updatedAt });
      }
    }
  }

  results.sort((a, b) => a.distanceKm - b.distanceKm);
  return results.slice(0, limit);
}

/**
 * Mark rider offline (remove from index).
 * @param {string} riderId
 */
function removeRider(riderId) {
  const loc = riderLocations.get(riderId);
  if (loc) {
    const hash = geoHash.encode(loc.lat, loc.lng, 7);
    const bucket = geoIndex.get(hash);
    if (bucket) {
      bucket.delete(riderId);
      if (bucket.size === 0) geoIndex.delete(hash);
    }
    riderLocations.delete(riderId);
  }
}

/**
 * Get all offline riders (silent beyond threshold).
 * @returns {Array<string>} riderIds
 */
function getOfflineRiders() {
  const now = Date.now();
  const offline = [];
  for (const [riderId, loc] of riderLocations.entries()) {
    if (now - loc.updatedAt > OFFLINE_THRESHOLD_MS) {
      offline.push(riderId);
    }
  }
  return offline;
}

/**
 * Get all rider locations (for simulator/debug).
 * @returns {Array<Object>}
 */
function getAllLocations() {
  const now = Date.now();
  const results = [];
  for (const [riderId, loc] of riderLocations.entries()) {
    if (now - loc.updatedAt <= OFFLINE_THRESHOLD_MS) {
      results.push({ riderId, lat: loc.lat, lng: loc.lng, updatedAt: loc.updatedAt });
    }
  }
  return results;
}

/**
 * Set offline threshold (ms).
 * @param {number} ms
 */
function setOfflineThreshold(ms) {
  OFFLINE_THRESHOLD_MS = ms;
}

/**
 * Haversine distance between two points in km.
 */
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

module.exports = {
  setRiderLocation,
  getRiderLocation,
  findNearbyRiders,
  removeRider,
  getOfflineRiders,
  getAllLocations,
  setOfflineThreshold,
  haversineDistance,
};