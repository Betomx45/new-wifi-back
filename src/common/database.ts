import Database from 'better-sqlite3';
import { chmodSync, existsSync } from 'node:fs';

const path = process.env.NEW_WIFI_DB || 'new-wifi.sqlite';
const existed = existsSync(path);
export const db: Database.Database = new Database(path);
if (!existed && path !== ':memory:') chmodSync(path, 0o600);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL,
    phone TEXT NOT NULL, address TEXT NOT NULL, staticIp TEXT, serviceStatus TEXT NOT NULL,
    createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    passwordHash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin', 'customer')),
    customerId TEXT UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
    name TEXT NOT NULL, email TEXT NOT NULL,
    CHECK((role = 'customer' AND customerId IS NOT NULL) OR (role = 'admin' AND customerId IS NULL))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    tokenHash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expiresAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS crm_customer_links (
    crmId INTEGER PRIMARY KEY,
    customerId TEXT NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE
  );
`);
const customerColumns = db.prepare('PRAGMA table_info(customers)').all() as { name: string }[];
if (!customerColumns.some(column => column.name === 'staticIp')) {
  db.exec('ALTER TABLE customers ADD COLUMN staticIp TEXT');
}
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS customers_static_ip_unique
    ON customers(staticIp) WHERE staticIp IS NOT NULL AND staticIp != '';
  CREATE TABLE IF NOT EXISTS access_control_states (
    customerId TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
    desiredStatus TEXT NOT NULL CHECK(desiredStatus IN ('ACTIVE', 'SUSPENDED')),
    actualStatus TEXT NOT NULL CHECK(actualStatus IN ('ACTIVE', 'SUSPENDED', 'UNKNOWN', 'ERROR')),
    operationSource TEXT NOT NULL CHECK(operationSource IN ('MANUAL', 'AUTOMATIC')),
    updatedAt TEXT NOT NULL,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS access_control_operation_locks (
    customerId TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
    staticIp TEXT NOT NULL UNIQUE,
    lockToken TEXT NOT NULL,
    acquiredAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS access_control_audit (
    id TEXT PRIMARY KEY,
    customerId TEXT NOT NULL,
    customerName TEXT NOT NULL,
    customerIp TEXT NOT NULL,
    siteId TEXT NOT NULL,
    administratorId TEXT NOT NULL,
    administratorName TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('SUSPEND', 'REACTIVATE')),
    operationSource TEXT NOT NULL CHECK(operationSource IN ('MANUAL', 'AUTOMATIC')),
    performedAt TEXT NOT NULL,
    previousStatus TEXT NOT NULL,
    actualStatus TEXT NOT NULL CHECK(actualStatus IN ('ACTIVE', 'SUSPENDED', 'UNKNOWN', 'ERROR')),
    controllerResponse TEXT,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS access_control_audit_customer_date
    ON access_control_audit(customerId, performedAt);
  CREATE TABLE IF NOT EXISTS access_control_subscriber_states (
    customerId TEXT NOT NULL,
    staticIp TEXT NOT NULL,
    desiredStatus TEXT NOT NULL CHECK(desiredStatus IN ('ACTIVE', 'SUSPENDED')),
    actualStatus TEXT NOT NULL CHECK(actualStatus IN ('ACTIVE', 'SUSPENDED', 'UNKNOWN', 'ERROR')),
    operationSource TEXT NOT NULL CHECK(operationSource IN ('MANUAL', 'AUTOMATIC')),
    updatedAt TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY(customerId, staticIp)
  );
  CREATE TABLE IF NOT EXISTS access_control_subscriber_operation_locks (
    customerId TEXT NOT NULL,
    staticIp TEXT NOT NULL UNIQUE,
    lockToken TEXT NOT NULL,
    acquiredAt INTEGER NOT NULL,
    PRIMARY KEY(customerId, staticIp)
  );
`);
const accessLockColumns = db.prepare('PRAGMA table_info(access_control_operation_locks)').all() as { name: string }[];
if (!accessLockColumns.some(column => column.name === 'lockToken')) {
  db.exec(`ALTER TABLE access_control_operation_locks ADD COLUMN lockToken TEXT NOT NULL DEFAULT ''`);
  db.exec('DELETE FROM access_control_operation_locks');
}
