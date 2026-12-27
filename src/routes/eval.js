const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { User } = require('../models/user');
const { Rider } = require('../models/rider');
const { getDb } = require('../config/db');

const router = express.Router();

// POST /api/eval/actors - Test hook for creating test actors
// No authentication required - used by automated tests
router.post('/actors', (req, res) => {
  try {
    if (process.env.ENABLE_EVAL !== 'true') {
      return res.status(403).json({ error: 'Forbidden', message: 'Eval mode not enabled' });
    }

    const { riders: nRiders, restaurants: nRestaurants, customers: nCustomers, near, rider_capacity } = req.body;

    if (!nRiders || !nRestaurants || !nCustomers || !near) {
      return res.status(400).json({ error: 'Validation failed', message: 'Missing required fields' });
    }

    const { lat, lng } = near;
    const capacity = rider_capacity || 2;

    const createdRiders = [];
    const createdRestaurants = [];
    const createdCustomers = [];

    // Create riders
    for (let i = 0; i < nRiders; i++) {
      const email = `rider${i}@test.com`;
      let id;
      try {
        const user = User.create({ id: `rider_${uuidv4().substring(0, 8)}`, email, password: 'password', role: 'rider' });
        id = user.id;
      } catch (e) {
        // User may already exist - find by email
        const existing = User.findByEmail(email);
        if (!existing) {
          // Skip this rider if we can't create or find the user
          continue;
        }
        id = existing.id;
      }
      let rider;
      try {
        rider = Rider.create({ id, userId: id, capacity });
      } catch (e) {
        // Rider may already exist
        rider = Rider.findById(id);
        if (!rider) {
          continue;
        }
      }
      // Place rider near the given location
      try {
        const offsetLat = lat + (Math.random() - 0.5) * 0.05;
        const offsetLng = lng + (Math.random() - 0.5) * 0.05;
        require('../services/location').updateRiderLocation(id, offsetLat, offsetLng);
      } catch (e) {
        // Location update failed, continue without it
      }
      createdRiders.push({ id, token: `rider_token_${id}`, capacity: rider.capacity });
    }

    // Create restaurants
    const db = getDb();
    const restaurantErrors = [];
    for (let i = 0; i < nRestaurants; i++) {
      const id = `rest_${uuidv4().substring(0, 8)}`;
      const email = `rest${i}@test.com`;
      try {
        User.create({ id, email, password: 'password', role: 'restaurant' });
        // Create restaurant profile (referenced by orders)
        const restStmt = db.prepare(
          `INSERT INTO restaurants (id, user_id, name, address, lat, lng) VALUES (?, ?, ?, ?, ?, ?)`
        );
        restStmt.bind([id, id, `Restaurant ${i}`, `${100 + i} Main St`, lat + (Math.random() - 0.5) * 0.1, lng + (Math.random() - 0.5) * 0.1]);
        restStmt.step();
        restStmt.free();
      } catch (e) {
        restaurantErrors.push(`Restaurant ${id}: ${e.message}`);
      }
      createdRestaurants.push({ id, token: `rest_token_${id}` });
    }

    // Create customers
    for (let i = 0; i < nCustomers; i++) {
      const id = `cust_${uuidv4().substring(0, 8)}`;
      const email = `cust${i}@test.com`;
      try {
        User.create({ id, email, password: 'password', role: 'customer' });
      } catch (e) {
        // User may already exist
      }
      createdCustomers.push({ id, token: `cust_token_${id}` });
    }

    return res.json({ riders: createdRiders, restaurants: createdRestaurants, customers: createdCustomers, errors: restaurantErrors.length > 0 ? restaurantErrors : undefined });
  } catch (err) {
    console.error('Eval actors error:', err.message);
    console.error(err.stack);
    return res.status(500).json({ error: 'Internal Server Error', message: err.message });
  }
});

module.exports = router;