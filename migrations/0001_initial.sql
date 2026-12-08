PRAGMA foreign_keys=ON;
CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), opens_at TEXT, closes_at TEXT, contact TEXT NOT NULL DEFAULT '');
INSERT INTO settings(id,opens_at) VALUES(1,NULL);
CREATE TABLE admins (email TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
INSERT INTO admins VALUES('owenhsu626@gmail.com',1,datetime('now'));
CREATE TABLE login_codes (email TEXT PRIMARY KEY, digest TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL);
CREATE TABLE sessions (digest TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES admins(email), expires_at INTEGER NOT NULL);
CREATE TABLE rate_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE registrations (
 id TEXT PRIMARY KEY, submission_key TEXT NOT NULL UNIQUE, data TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 payment_status TEXT NOT NULL DEFAULT 'pending', checked_in INTEGER NOT NULL DEFAULT 0,
 deposit_status TEXT NOT NULL DEFAULT 'pending', ticket TEXT NOT NULL UNIQUE
);
CREATE INDEX registrations_created ON registrations(created_at);
CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, registration_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE emails (id TEXT PRIMARY KEY, registration_id TEXT, kind TEXT NOT NULL, recipient TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', error TEXT, created_at TEXT NOT NULL, sent_at TEXT);
