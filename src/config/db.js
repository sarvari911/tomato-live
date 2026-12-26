const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

let db = null;
let initPromise = null;

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const SQL = await initSqlJs();
    const dbPath = path.join(__dirname, '../../data/tomato.db');
    const dataDir = path.dirname(dbPath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

    if (fs.existsSync(dbPath)) {
      const file = fs.readFileSync(dbPath);
      db = new SQL.Database(file);
    } else {
      db = new SQL.Database();
    }

    // Enable WAL mode and foreign keys
    db.run('PRAGMA journal_mode = WAL');
    db.run('PRAGMA foreign_keys = ON');

    // Auto-save to disk every 30 seconds
    setInterval(() => {
      try {
        fs.writeFileSync(dbPath, db.export());
      } catch (e) {}
    }, 30000);

    // Save on exit
    process.on('exit', () => {
      try { fs.writeFileSync(dbPath, db.export()); } catch (e) {}
    });

    return db;
  })();
  return initPromise;
}

function getDb() {
  if (!db) throw new Error('Database not initialized. Call init() first.');
  return db;
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

function queryOne(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let result = null;
  if (stmt.step()) {
    result = stmt.getAsObject();
  }
  stmt.free();
  return result;
}

module.exports = { init, getDb, queryAll, queryOne };