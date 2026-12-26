const { getDb } = require('../config/db');
const { Order } = require('../models/order');
const { Rider } = require('../models/rider');
const { v4: uuidv4 } = require('uuid');

function getOrderStatusSummary(orderId) {
  const order = Order.findById(orderId);
  if (!order) {
    return { answer: 'Order not found.', grounded: false };
  }

  const rider = order.rider_id ? Rider.findById(order.rider_id) : null;
  const geo = require('../config/geo');
  const location = order.rider_id ? geo.getRiderLocation(order.rider_id) : null;

  let answer = `Your order #${order.id} is currently ${order.status.toLowerCase()}.`;

  if (order.status === 'PLACED') {
    answer += ' The restaurant has not yet accepted your order.';
  } else if (order.status === 'ACCEPTED') {
    answer += ' The restaurant has accepted your order and is preparing it.';
    if (rider) {
      answer += ` Rider ${rider.id} has been assigned.`;
    } else {
      answer += ' A rider is being assigned.';
    }
  } else if (order.status === 'READY') {
    answer += ' Your food is ready for pickup. A rider is being dispatched.';
  } else if (order.status === 'PICKED_UP') {
    answer += ' The rider has picked up your order and is on the way.';
    if (location) {
      answer += ` The rider is currently at ${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}.`;
    }
    if (order.eta_minutes) {
      answer += ` Estimated delivery in ${order.eta_minutes} minutes.`;
    }
  } else if (order.status === 'DELIVERED') {
    answer += ' Your order has been delivered.';
    if (order.delivered_at) {
      answer += ` Delivered at ${order.delivered_at}.`;
    }
  } else if (order.status === 'CANCELLED') {
    answer += ' Your order has been cancelled.';
    if (order.cancelled_at) {
      answer += ` Cancelled at ${order.cancelled_at}.`;
    }
  }

  return { answer, grounded: true, order, rider, location };
}

function classifyDelayReason(orderId) {
  const order = Order.findById(orderId);
  if (!order) {
    return { reason: 'unknown', details: 'Order not found' };
  }

  const now = new Date();
  const createdAt = new Date(order.created_at);
  const minutesSinceCreation = (now - createdAt) / 60000;

  let reason = 'on_time';
  let details = 'Order is progressing normally.';

  if (order.status === 'PLACED' && minutesSinceCreation > 15) {
    reason = 'restaurant_delay';
    details = 'Order has been placed for more than 15 minutes but restaurant has not accepted it.';
  } else if (order.status === 'ACCEPTED' && minutesSinceCreation > 30) {
    reason = 'preparation_delay';
    details = 'Order accepted but food not ready after 30 minutes.';
  } else if (order.status === 'READY' && minutesSinceCreation > 20) {
    reason = 'dispatch_delay';
    details = 'Food ready but no rider assigned yet.';
  } else if (order.status === 'PICKED_UP' && order.eta_minutes && order.eta_minutes > 30) {
    reason = 'delivery_delay';
    details = 'Rider picked up order but ETA exceeds 30 minutes.';
  } else if (order.status === 'CANCELLED') {
    reason = 'cancelled';
    details = 'Order was cancelled.';
  }

  return { reason, details, order, minutesSinceCreation };
}

function answerQuestion(question, orderId) {
  const q = question.toLowerCase();
  const convId = uuidv4();
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO support_conversations (id, order_id, user_id, question, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `);

  let userId = null;
  if (orderId) {
    const order = Order.findById(orderId);
    if (order) userId = order.customer_id;
  }
  stmt.bind([convId, orderId || null, userId || 'anonymous', question]);
  stmt.step();
  stmt.free();

  if (q.includes('where is my order') || q.includes("where's my order") || q.includes('order status')) {
    if (!orderId) {
      return { answer: 'Please provide your order ID so I can check its status.', grounded: false, conversationId: convId };
    }
    const result = getOrderStatusSummary(orderId);
    db.run('UPDATE support_conversations SET answer = ? WHERE id = ?', [result.answer, convId]);
    return { answer: result.answer, grounded: result.grounded, order: result.order, conversationId: convId };
  }

  if (q.includes('why is it late') || q.includes('why is my order late') || q.includes('delay')) {
    if (!orderId) {
      return { answer: 'Please provide your order ID so I can check for delays.', grounded: false, conversationId: convId };
    }
    const classification = classifyDelayReason(orderId);
    let answer = `Regarding order #${orderId}: `;
    if (classification.reason === 'on_time') {
      answer += 'Your order is on time and progressing normally.';
    } else if (classification.reason === 'restaurant_delay') {
      answer += 'The restaurant is taking longer than expected to accept your order.';
    } else if (classification.reason === 'preparation_delay') {
      answer += 'The restaurant has accepted your order but is still preparing it.';
    } else if (classification.reason === 'dispatch_delay') {
      answer += 'Your food is ready but no rider has been assigned yet.';
    } else if (classification.reason === 'delivery_delay') {
      answer += 'The rider has picked up your order but delivery is taking longer than expected.';
    } else if (classification.reason === 'cancelled') {
      answer += 'Your order has been cancelled.';
    }
    answer += ` (Classification: ${classification.reason})`;

    db.run('UPDATE support_conversations SET answer = ? WHERE id = ?', [answer, convId]);
    return { answer, grounded: true, classification, order: classification.order, conversationId: convId };
  }

  const orderIdMatch = question.match(/#?(\d{8,})/);
  if (orderIdMatch) {
    const extractedId = orderIdMatch[1];
    const order = Order.findById(extractedId);
    if (order) {
      return answerQuestion(question, extractedId);
    }
  }

  return {
    answer: "I can help you check 'where is my order?' or 'why is it late?'. Please provide your order ID.",
    grounded: false,
    conversationId: convId,
  };
}

module.exports = { getOrderStatusSummary, classifyDelayReason, answerQuestion };