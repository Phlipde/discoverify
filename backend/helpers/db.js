// SQLite storage (replaces MongoDB). Uses Node's built-in node:sqlite, so no
// native module has to be compiled. Each table stores one JSON document per
// row; the models below expose the small Mongoose-like API the rest of the
// code already used (find, findOne, create, deleteOne, doc.save, doc.toObject).
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

// `node --test` must never touch the real file.
const DB_PATH =
  process.env.DB_PATH ||
  (process.env.NODE_TEST_CONTEXT ? ':memory:' : path.resolve(__dirname, '../data/discoverify.db'));

let db = null;

function getDb() {
  if (!db) {
    if (DB_PATH !== ':memory:') {
      fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    }
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  return db;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
}

// Fill in missing keys from defaults, recursively for nested objects.
function applyDefaults(data, defaults) {
  const out = { ...data };
  for (const [key, def] of Object.entries(defaults)) {
    if (out[key] === undefined || out[key] === null) {
      if (out[key] === null && !isPlainObject(def)) continue;
      out[key] = clone(def);
    } else if (isPlainObject(def) && isPlainObject(out[key])) {
      out[key] = applyDefaults(out[key], def);
    }
  }
  return out;
}

function reviveDates(obj, dateFields) {
  if (Array.isArray(obj)) {
    obj.forEach((x) => reviveDates(x, dateFields));
  } else if (isPlainObject(obj)) {
    for (const [key, value] of Object.entries(obj)) {
      if (dateFields.includes(key) && typeof value === 'string') {
        obj[key] = new Date(value);
      } else if (typeof value === 'object') {
        reviveDates(value, dateFields);
      }
    }
  }
  return obj;
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([field, cond]) => {
    if (isPlainObject(cond) && Array.isArray(cond.$in)) {
      return cond.$in.includes(doc[field]);
    }
    return doc[field] === cond;
  });
}

/**
 * @param {object} opts
 * @param {string} opts.table     table name
 * @param {string} opts.keyField  field used as primary key
 * @param {function} [opts.defaults]  () => default document fields
 * @param {string[]} [opts.dateFields] fields to turn back into Date objects
 */
function makeModel({ table, keyField, defaults = () => ({}), dateFields = [] }) {
  let ready = false;
  function ensureTable() {
    if (!ready) {
      getDb().exec(
        `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, data TEXT NOT NULL)`
      );
      ready = true;
    }
    return getDb();
  }

  class Model {
    constructor(data = {}) {
      Object.assign(this, reviveDates(applyDefaults(clone(data), defaults()), dateFields));
      Object.defineProperty(this, '_storedKey', {
        value: null,
        writable: true,
        enumerable: false,
      });
    }

    toObject() {
      return reviveDates(clone({ ...this }), dateFields);
    }

    async save() {
      const key = this[keyField];
      if (!key) throw new Error(`${table}: ${keyField} is required`);
      const conn = ensureTable();
      if (this._storedKey && this._storedKey !== key) {
        conn.prepare(`DELETE FROM ${table} WHERE id = ?`).run(this._storedKey);
      }
      conn
        .prepare(
          `INSERT INTO ${table} (id, data) VALUES (?, ?)
           ON CONFLICT(id) DO UPDATE SET data = excluded.data`
        )
        .run(String(key), JSON.stringify({ ...this }));
      this._storedKey = key;
      return this;
    }

    static fromRow(row) {
      const doc = new Model(JSON.parse(row.data));
      doc._storedKey = row.id;
      return doc;
    }

    static async find(query = {}) {
      const conn = ensureTable();
      const cond = query[keyField];
      let rows;
      if (isPlainObject(cond) && Array.isArray(cond.$in)) {
        if (cond.$in.length === 0) return [];
        const marks = cond.$in.map(() => '?').join(',');
        rows = conn
          .prepare(`SELECT id, data FROM ${table} WHERE id IN (${marks})`)
          .all(...cond.$in.map(String));
      } else if (typeof cond === 'string') {
        rows = conn.prepare(`SELECT id, data FROM ${table} WHERE id = ?`).all(cond);
      } else {
        rows = conn.prepare(`SELECT id, data FROM ${table}`).all();
      }
      return rows.map(Model.fromRow).filter((d) => matches(d, query));
    }

    static async findOne(query = {}) {
      const docs = await Model.find(query);
      return docs[0] || null;
    }

    static async create(data) {
      const doc = new Model(data);
      return doc.save();
    }

    static async deleteOne(query = {}) {
      const doc = await Model.findOne(query);
      if (!doc) return { deletedCount: 0 };
      ensureTable()
        .prepare(`DELETE FROM ${table} WHERE id = ?`)
        .run(String(doc._storedKey || doc[keyField]));
      return { deletedCount: 1 };
    }
  }

  return Model;
}

function close() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = { DB_PATH, getDb, makeModel, close, applyDefaults };
