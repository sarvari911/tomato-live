const crypto = require('crypto');
const { getDb } = require('../config/db');
const { Payment } = require('../models/payment');
const { Order } = require('../models/order');

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'whsec_aiopen_r2_test';

/**
 * Payment service - verifies webhook signatures and processes payments idempotently.
 */

function verifySignature(timestamp, v1, rawBody) {
  const expected = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  // Constant-time comparison
  const expectedBuf = Buffer.from(expected, 'hex');
  const v1Buf = Buffer.from(v1, 'hex');
  if (expectedBuf.length !== v1Buf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, v1Buf);
}

function parseWebhookHeader(header) {
  // Format: t=<unix seconds>,v1=<hex HMAC-SHA256>
  const parts = header.split(',');
  let t = null;
  let v1 = null;
  for (const part of parts) {
    const [key, ...valueParts] = part.split('=');
    const value = valueParts.join('=');
    if (key === 't') t = value;
    if (key === 'v1') v1 = value;
  }
  return { t, v1 };
}

/**
 * Process a payment webhook. Idempotent - returns existing result if already processed.
 * @param {Object} body - { id, type, data: { order_id, amount } }
 * @param {string} rawBody - raw request body string
 * @param {string} signatureHeader - X-Signature header value
 * @returns {Object} { success, payment, order }
 */
async function processWebhook(body, rawBody, signatureHeader) {
  const { id, type, data } = body;

  if (!id || !type || !data) {
    throw new Error('Invalid webhook payload');
  }

  if (type !== 'payment.succeeded') {
    return { success: true, message: `Event type ${type} ignored` };
  }

  const { order_id, amount } = data;

  // Parse signature
  const { t, v1 } = parseWebhookHeader(signatureHeader || '');
  if (!t || !v1) {
    throw new Error('Missing signature header');
  }

  // Check replay: timestamp older than 5 minutes
  const ts = parseInt(t, 10);
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > 300) {
    throw new Error('Timestamp outside tolerance window');
  }

  // Verify signature
  if (!verifySignature(t, v1, rawBody)) {
    throw new Error('Invalid signature');
  }

  // Idempotency: check if payment already processed
  const existing = Payment.findByIdempotencyKey(id);
  if (existing) {
    return { success: true, payment: existing, order: Order.findById(existing.order_id), alreadyProcessed: true };
  }

  // Find order
  const order = Order.findById(order_id);
  if (!order) {
    throw new Error('Order not found');
  }

  // Create payment record idempotently
  const payment = Payment.create({
    id,
    orderId: order_id,
    amount,
    idempotencyKey: id,
  });

  // Update order payment status
  Order.updatePayment(order_id, 'paid', id);

  // Mark payment as succeeded
  Payment.updateStatus(id, 'succeeded');

  // Only accept the order after payment succeeds
  if (order.status === 'PLACED') {
    Order.transition(order_id, 'ACCEPTED');
  }

  return { success: true, payment, order: Order.findById(order_id), alreadyProcessed: false };
}

module.exports = {
  verifySignature,
  parseWebhookHeader,
  processWebhook,
  WEBHOOK_SECRET,
};