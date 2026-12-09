CREATE INDEX registrations_check_in_name ON registrations (
  lower(replace(replace(trim(json_extract(data,'$.name')), ' ', ''), '　', ''))
);

CREATE TABLE event_passes (
  registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  gift_code TEXT NOT NULL UNIQUE,
  refund_code TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  gift_redeemed_at TEXT,
  gift_redeemed_by TEXT
);
