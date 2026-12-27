const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { Order } = require('../models/order');
const { Rider } = require('../models/rider');
const { authenticate, requireRole } = require('../middleware/auth');
const { validate, orderCreateSchema, orderStatusSchema } = require('../middleware/validation');
const { processReadyOrders } = require('../services/dispatch');
const { updateRiderLocation } = require('../services/location');
const { errorHandler } = require('../middleware/errorHandler');

const router = express.Router();

// POST /api/orders - Create order (idempotent)
router.post('/', authenticate, requireRole('customer'), validate(orderCreateSchema), (req, res) => {
  try {
    const idempotencyKey = req.headers['idempotency-key'];
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'Validation failed', message: 'Idempotency-Key header is required' });
    }

    // Check idempotency
    const existing = Order.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      return res.status(200).json({ order: existing });
    }

    const id = `ord_${uuidv4().replace(/-/g, '').substring(0, 16)}`;
    const orderData = {
      id,
      customerId: req.user.id,
      restaurantId: req.body.restaurant_id,
      total: req.body.total,
      pickupLat: req.body.pickup_lat,
      pickupLng: req.body.pickup_lng,
      dropoffLat: req.body.dropoff_lat,
      dropoffLng: req.body.dropoff_lng,
      idempotencyKey,
    };

    const order = Order.create(orderData);

    // If payment already paid (webhook arrived first), accept the order
    if (order.payment_status === 'paid') {
      Order.transition(id, 'ACCEPTED');
    }

    // Trigger dispatch asynchronously (not in HTTP request)
    setImmediate(() => processReadyOrders());

    return res.status(201).json({ order });
  } catch (err) {
    console.error('Create order error:', err.message);
    return res.status(500).json({ error: 'Internal Server Error', message: err.message });
  }
});

// POST /api/orders/:id/status - Update order status
router.post('/:id/status', authenticate, validate(orderStatusSchema), (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const order = Order.findById(id);
  if (!order) {
    return res.status(404).json({ error: 'Not Found', message: 'Order not found' });
  }

  // Authorization: customer can cancel, restaurant can accept/ready, rider can pick_up/deliver
  if (req.user.role === 'customer' && status !== 'CANCELLED') {
    return res.status(403).json({ error: 'Forbidden', message: 'Customers can only cancel orders' });
  }
  if (req.user.role === 'restaurant' && !['ACCEPTED', 'READY', 'CANCELLED'].includes(status)) {
    return res.status(403).json({ error: 'Forbidden', message: 'Restaurants can only accept, mark ready, or cancel' });
  }
  if (req.user.role === 'rider' && !['PICKED_UP', 'DELIVERED', 'CANCELLED'].includes(status)) {
    return res.status(403).json({ error: 'Forbidden', message: 'Riders can only pick up, deliver, or cancel' });
  }
  if (req.user.role === 'rider' && order.rider_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not assigned to this order' });
  }
  if (req.user.role === 'restaurant') {
    const { getDb, queryOne } = require('../config/db');
    const restProfile = queryOne('SELECT id FROM restaurants WHERE user_id = ?', [req.user.id]);
    if (!restProfile || restProfile.id !== order.restaurant_id) {
      return res.status(403).json({ error: 'Forbidden', message: 'Not your restaurant order' });
    }
  }
  if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your order' });
  }

  try {
    const updated = Order.transition(id, status, req.user.role === 'rider' ? req.user.id : order.rider_id);

    // If READY, trigger dispatch
    if (status === 'READY') {
      setImmediate(() => processReadyOrders());
    }

    // If PICKED_UP, calculate ETA
    if (status === 'PICKED_UP' && order.rider_id) {
      const rider = Rider.findById(order.rider_id);
      const geo = require('../config/geo');
      const loc = geo.getRiderLocation(order.rider_id);
      let eta = 30;
      if (loc && order.dropoff_lat && order.dropoff_lng) {
        const dist = geo.haversineDistance(loc.lat, loc.lng, order.dropoff_lat, order.dropoff_lng);
        eta = Math.max(10, Math.ceil(dist * 4)); // ~4 min per km in city
      }
      Order.updateETA(id, eta);
    }

    return res.json({ order: updated });
  } catch (err) {
    if (err.message.includes('Illegal transition')) {
      return res.status(409).json({ error: 'Conflict', message: err.message });
    }
    throw err;
  }
});

// GET /api/orders/:id
router.get('/:id', authenticate, (req, res) => {
  const order = Order.findById(req.params.id);
  if (!order) {
    return res.status(404).json({ error: 'Not Found', message: 'Order not found' });
  }

  // Authorization
  if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your order' });
  }
  if (req.user.role === 'restaurant') {
    const { queryOne } = require('../config/db');
    const restProfile = queryOne('SELECT id FROM restaurants WHERE user_id = ?', [req.user.id]);
    if (!restProfile || restProfile.id !== order.restaurant_id) {
      return res.status(403).json({ error: 'Forbidden', message: 'Not your restaurant order' });
    }
  }
  if (req.user.role === 'rider' && order.rider_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not assigned to this order' });
  }

  return res.json({ order });
});

module.exports = router;