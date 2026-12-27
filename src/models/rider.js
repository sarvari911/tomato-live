const { getDb, queryAll, queryOne } = require('../config/db');
const geo = require('../config/geo');

class Rider {
  static create(riderData) {
    const db = getDb();
    const { id, userId, capacity } = riderData;

    const stmt = db.prepare(
      `INSERT INTO riders (id, user_id, capacity, current_load, status) VALUES (?, ?, ?, 0, 'offline')`
    );
    stmt.bind([id, userId, capacity]);
    stmt.step();
    stmt.free();

    return Rider.findById(id);
  }

  static findById(id) {
    const db = getDb();
    const row = queryOne('SELECT * FROM riders WHERE id = ?', [id]);
    if (!row) return null;
    return Rider._rowToObject(row);
  }

  static findByUserId(userId) {
    const db = getDb();
    const row = queryOne('SELECT * FROM riders WHERE user_id = ?', [userId]);
    if (!row) return null;
    return Rider._rowToObject(row);
  }

  static findOnline() {
    const db = getDb();
    const rows = queryAll("SELECT * FROM riders WHERE status = 'online' AND current_load < capacity");
    return rows.map(Rider._rowToObject);
  }

  static findAll() {
    const db = getDb();
    const rows = queryAll('SELECT * FROM riders');
    return rows.map(Rider._rowToObject);
  }

  static updateStatus(id, status) {
    const db = getDb();
    const stmt = db.prepare('UPDATE riders SET status = ? WHERE id = ?');
    stmt.bind([status, id]);
    stmt.step();
    stmt.free();
    return Rider.findById(id);
  }

  static updateLoad(id, load) {
    const db = getDb();
    const stmt = db.prepare('UPDATE riders SET current_load = ? WHERE id = ?');
    stmt.bind([load, id]);
    stmt.step();
    stmt.free();
    return Rider.findById(id);
  }

  static incrementLoad(id) {
    const db = getDb();
    const stmt = db.prepare('UPDATE riders SET current_load = current_load + 1 WHERE id = ?');
    stmt.bind([id]);
    stmt.step();
    stmt.free();
    return Rider.findById(id);
  }

  static decrementLoad(id) {
    const db = getDb();
    const stmt = db.prepare('UPDATE riders SET current_load = current_load - 1 WHERE id = ?');
    stmt.bind([id]);
    stmt.step();
    stmt.free();
    return Rider.findById(id);
  }

  static canTakeMore(id) {
    const rider = Rider.findById(id);
    if (!rider) return false;
    return rider.current_load < rider.capacity && rider.status === 'online';
  }

  static _rowToObject(row) {
    return {
      id: row.id,
      user_id: row.user_id,
      capacity: row.capacity,
      current_load: row.current_load,
      status: row.status,
    };
  }
}

module.exports = { Rider };