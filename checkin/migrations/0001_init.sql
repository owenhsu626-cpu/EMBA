-- 報到系統初始結構
CREATE TABLE people (
  id TEXT PRIMARY KEY,                 -- 人員編號，例：P0001
  seq INTEGER NOT NULL,                -- 名單排序
  reg_method TEXT NOT NULL DEFAULT '', -- 報名方式
  identity TEXT NOT NULL DEFAULT '',   -- 報名身分
  name TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT '',      -- 級別
  group_name TEXT NOT NULL DEFAULT '', -- 組別
  table_no TEXT NOT NULL DEFAULT '',   -- 桌次
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  meal TEXT NOT NULL DEFAULT '',
  companions INTEGER NOT NULL DEFAULT 0,
  paid_date TEXT NOT NULL DEFAULT '',  -- 繳費日期
  deposit_method TEXT NOT NULL DEFAULT '', -- 保證金處理方式
  note TEXT NOT NULL DEFAULT '',
  gift_code TEXT NOT NULL UNIQUE,      -- 贈品 QR 代碼
  refund_no TEXT UNIQUE,               -- 退款編號 R1001 起，只發給現金退還者
  checked_in_at TEXT,
  gift_redeemed_at TEXT,
  refunded_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX people_seq ON people(seq);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT,
  actor TEXT NOT NULL,                 -- public / staff / admin
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX audit_person ON audit(person_id);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
