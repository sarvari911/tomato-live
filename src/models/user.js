const { getDb, queryOne } = require('../config/db');
const bcrypt = require('bcryptjs');

class User {
  static create(userData) {
    const db = getDb();
    const { v4: uuidv4 } = require('uuid');
    const { id = uuidv4(), email, password, role } = userData;
    const passwordHash = bcrypt.hashSync(password, 10);

    const stmt = db.prepare(
      `INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)`
    );
    stmt.bind([id, email, passwordHash, role]);
    stmt.step();
    stmt.free();

    return User.findById(id);
  }

  static findById(id) {
    const db = getDb();
    const row = queryOne('SELECT * FROM users WHERE id = ?', [id]);
    if (!row) return null;
    return { id: row.id, email: row.email, role: row.role };
  }

  static findByEmail(email) {
    const db = getDb();
    const row = queryOne('SELECT * FROM users WHERE email = ?', [email]);
    if (!row) return null;
    return { id: row.id, email: row.email, password_hash: row.password_hash, role: row.role };
  }

  static verifyPassword(plainPassword, hash) {
    return bcrypt.compareSync(plainPassword, hash);
  }
}

module.exports = { User };