/** Слой доступа к данным. Все запросы параметризованы (защита от SQL-инъекций). */

const toBusiness = (row) => row && ({
  id: row.id,
  name: row.name,
  iin: row.iin,
  city: row.city,
  regime: row.regime,
  hasEmployees: Boolean(row.has_employees),
  vatPayer: Boolean(row.vat_payer),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toCalculation = (row) => row && ({
  id: row.id,
  businessId: row.business_id,
  kind: row.kind,
  title: row.title,
  input: JSON.parse(row.input_json),
  result: JSON.parse(row.result_json),
  createdAt: row.created_at,
});

export function createRepositories(db) {
  const users = {
    create({ email, name, passwordHash }) {
      const r = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, passwordHash);
      return users.findById(Number(r.lastInsertRowid));
    },
    findByEmail(email) {
      return db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    },
    findById(id) {
      const row = db.prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').get(id);
      return row && { id: row.id, email: row.email, name: row.name, createdAt: row.created_at };
    },
  };

  const businesses = {
    list(userId) {
      return db.prepare('SELECT * FROM businesses WHERE user_id = ? ORDER BY id').all(userId).map(toBusiness);
    },
    get(userId, id) {
      return toBusiness(db.prepare('SELECT * FROM businesses WHERE user_id = ? AND id = ?').get(userId, id));
    },
    create(userId, b) {
      const r = db.prepare(
        'INSERT INTO businesses (user_id, name, iin, city, regime, has_employees, vat_payer) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(userId, b.name, b.iin ?? null, b.city ?? null, b.regime, b.hasEmployees ? 1 : 0, b.vatPayer ? 1 : 0);
      return businesses.get(userId, Number(r.lastInsertRowid));
    },
    update(userId, id, b) {
      db.prepare(
        `UPDATE businesses SET name = ?, iin = ?, city = ?, regime = ?, has_employees = ?, vat_payer = ?,
         updated_at = datetime('now') WHERE user_id = ? AND id = ?`,
      ).run(b.name, b.iin ?? null, b.city ?? null, b.regime, b.hasEmployees ? 1 : 0, b.vatPayer ? 1 : 0, userId, id);
      return businesses.get(userId, id);
    },
    remove(userId, id) {
      return db.prepare('DELETE FROM businesses WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
    },
  };

  const calculations = {
    list(userId, limit = 50) {
      return db.prepare('SELECT * FROM calculations WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit).map(toCalculation);
    },
    create(userId, c) {
      const r = db.prepare(
        'INSERT INTO calculations (user_id, business_id, kind, title, input_json, result_json) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(userId, c.businessId ?? null, c.kind, c.title, JSON.stringify(c.input), JSON.stringify(c.result));
      return toCalculation(db.prepare('SELECT * FROM calculations WHERE id = ?').get(Number(r.lastInsertRowid)));
    },
    remove(userId, id) {
      return db.prepare('DELETE FROM calculations WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
    },
  };

  const eventStatus = {
    doneIds(businessId) {
      return new Set(db.prepare('SELECT event_id FROM event_status WHERE business_id = ? AND done = 1').all(businessId).map((r) => r.event_id));
    },
    set(businessId, eventId, done) {
      if (done) {
        db.prepare(
          `INSERT INTO event_status (business_id, event_id, done) VALUES (?, ?, 1)
           ON CONFLICT(business_id, event_id) DO UPDATE SET done = 1, done_at = datetime('now')`,
        ).run(businessId, eventId);
      } else {
        db.prepare('DELETE FROM event_status WHERE business_id = ? AND event_id = ?').run(businessId, eventId);
      }
    },
  };

  return { users, businesses, calculations, eventStatus };
}
