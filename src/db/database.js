import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Версионированные миграции. Новая миграция добавляется в конец массива,
 * существующие не изменяются.
 */
const MIGRATIONS = [
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
     name          TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     created_at    TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE businesses (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name          TEXT NOT NULL,
     iin           TEXT,
     city          TEXT,
     regime        TEXT NOT NULL CHECK (regime IN ('selfEmployed','simplified','general')),
     has_employees INTEGER NOT NULL DEFAULT 0,
     vat_payer     INTEGER NOT NULL DEFAULT 0,
     created_at    TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX idx_businesses_user ON businesses(user_id);
   CREATE TABLE calculations (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
     kind        TEXT NOT NULL,
     title       TEXT NOT NULL,
     input_json  TEXT NOT NULL,
     result_json TEXT NOT NULL,
     created_at  TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX idx_calculations_user ON calculations(user_id, created_at DESC);
   CREATE TABLE event_status (
     business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
     event_id    TEXT NOT NULL,
     done        INTEGER NOT NULL DEFAULT 1,
     done_at     TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (business_id, event_id)
   );`,
];

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const current = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get().v;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, datetime('now'))").run(i + 1);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
