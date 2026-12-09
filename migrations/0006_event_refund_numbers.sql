CREATE TABLE event_passes_with_optional_refund (
  registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  gift_code TEXT NOT NULL UNIQUE,
  refund_code TEXT UNIQUE,
  issued_at TEXT NOT NULL,
  gift_redeemed_at TEXT,
  gift_redeemed_by TEXT
);

INSERT INTO event_passes_with_optional_refund
  (registration_id,gift_code,refund_code,issued_at,gift_redeemed_at,gift_redeemed_by)
SELECT registration_id,gift_code,refund_code,issued_at,gift_redeemed_at,gift_redeemed_by FROM event_passes;

DROP TABLE event_passes;
ALTER TABLE event_passes_with_optional_refund RENAME TO event_passes;

CREATE TABLE event_refund_sequence (
  id INTEGER PRIMARY KEY CHECK(id=1),
  next_number INTEGER NOT NULL CHECK(next_number BETWEEN 12001 AND 100000)
);

INSERT INTO event_refund_sequence(id,next_number) VALUES(1,12001);
