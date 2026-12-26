const { getDb, queryOne } = require('../config/db');

class Payment {
  static create(paymentData) {
    const db = getDb();
    const { v4: uuidv4 } = require('uuid');
    const { id = uuidv4(), orderId, amount, idempotencyKey } = paymentData;

    const stmt = db.prepare(
      `INSERT INTO payments (id, order_id, amount, status, idempotency_key) VALUES (?, ?, ?, 'pending', ?)`
    );
    stmt.bind([id, orderId, amount, idempotencyKey]);
    stmt.step();
    stmt.free();

    return Payment.findById(id);
  }

  static findById(id) {
    const db = getDb();
    const row = queryOne('SELECT * FROM payments WHERE id = ?', [id]);
    if (!row) return null;
    return {
      id: row.id,
      order_id: row.order_id,
      amount: row.amount,
      status: row.status,
      idempotency_key: row.idempotency_key,
      processed_at: row.processed_at,
      created_at: row.created_at,
    };
  }

  static findByOrderId(orderId) {
    const db = getDb();
    const row = queryOne('SELECT * FROM payments WHERE order_id = ?', [orderId]);
    if (!row) return null;
    return {
      id: row.id,
      order_id: row.order_id,
      amount: row.amount,
      status: row.status,
      idempotency_key: row.idempotency_key,
      processed_at: row.processed_at,
      created_at: row.created_at,
    };
  }

  static findByIdempotencyKey(key) {
    const db = getDb();
    const row = queryOne('SELECT * FROM payments WHERE idempotency_key = ?', [key]);
    if (!row) return null;
    return {
      id: row.id,
      order_id: row.order_id,
      amount: row.amount,
      status: row.status,
      idempotency_key: row.idempotency_key,
      processed_at: row.processed_at,
      created_at: row.created_at,
    };
  }

  static updateStatus(id, status) {
    const db = getDb();
    const now = new Date().toISOString();
    const stmt = db.prepare('UPDATE payments SET status = ?, processed_at = ? WHERE id = ?');
    stmt.bind([status, now, id]);
    stmt.step();
    stmt.free();
    return Payment.findById(id);
  }
}

module.exports = { Payment };