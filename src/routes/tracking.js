const express = require('express');
const { authenticate } = require('../middleware/auth');
const { Order } = require('../models/order');
const { Rider } = require('../models/rider');

const router = express.Router();

// In-memory SSE clients: orderId -> Set of response objects
const sseClients = new Map();

function getSseClients(orderId) {
  if (!sseClients.has(orderId)) sseClients.set(orderId, new Set());
  return sseClients.get(orderId);
}

function broadcastToOrder(orderId, data) {
  const clients = getSseClients(orderId);
  const message = `data: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.write(message);
    } catch (err) {
      clients.delete(client);
    }
  }
}

// GET /api/orders/:id/track - SSE tracking endpoint
router.get('/:id/track', authenticate, (req, res) => {
  const orderId = req.params.id;

  const order = Order.findById(orderId);
  if (!order) {
    return res.status(404).json({ error: 'Not Found', message: 'Order not found' });
  }

  // Authorization
  if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your order' });
  }
  if (req.user.role === 'rider' && order.rider_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not assigned to this order' });
  }
  if (req.user.role === 'restaurant' && order.restaurant_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your restaurant order' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  res.write(`data: ${JSON.stringify({ type: 'connected', orderId })}\n\n`);

  const clients = getSseClients(orderId);
  clients.add(res);

  req.on('close', () => {
    clients.delete(res);
  });
});

// POST /api/internal/tracking/broadcast - Internal endpoint to broadcast tracking updates
router.post('/internal/tracking/broadcast', (req, res) => {
  const { orderId, type, data } = req.body;
  if (!orderId) {
    return res.status(400).json({ error: 'Bad Request', message: 'orderId required' });
  }
  broadcastToOrder(orderId, { type, ...data, timestamp: new Date().toISOString() });
  return res.json({ ok: true });
});

module.exports = { router, broadcastToOrder };