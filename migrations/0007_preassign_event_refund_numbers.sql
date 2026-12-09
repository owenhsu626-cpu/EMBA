CREATE TABLE event_refund_assignments (
  registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  number INTEGER NOT NULL UNIQUE CHECK(number BETWEEN 12001 AND 99999)
);

-- Eligibility matches requiresDeposit and needsCashRefund in public/fees.js.
CREATE VIEW event_cash_refund_eligible AS
SELECT id, created_at
FROM registrations
WHERE payment_status='confirmed'
  AND deposit_status='pending'
  AND json_extract(data,'$.depositChoice')='全額現場退還（現金）'
  AND COALESCE(json_extract(data,'$.registrationType'),'')<>'table'
  AND CASE
    WHEN COALESCE(json_extract(data,'$.attendeeType'),'')<>''
      THEN json_extract(data,'$.attendeeType') IN ('alumni','alumni_association')
    ELSE COALESCE(json_extract(data,'$.group'),'') NOT IN ('師長','貴賓','認桌方案','校友會貴賓')
  END;

-- Keep any five-digit codes that were already visible on the test site.
INSERT INTO event_refund_assignments(registration_id,number)
SELECT registration_id, CAST(substr(refund_code,2) AS INTEGER)
FROM event_passes
WHERE refund_code GLOB 'R[0-9][0-9][0-9][0-9][0-9]'
  AND CAST(substr(refund_code,2) AS INTEGER)>=12001;

UPDATE event_refund_sequence
SET next_number=max(next_number, COALESCE((SELECT max(number)+1 FROM event_refund_assignments),12001))
WHERE id=1;

INSERT INTO event_refund_assignments(registration_id,number)
SELECT e.id, s.next_number + row_number() OVER (ORDER BY julianday(e.created_at),e.id) - 1
FROM event_cash_refund_eligible e CROSS JOIN event_refund_sequence s
WHERE s.id=1 AND NOT EXISTS (SELECT 1 FROM event_refund_assignments a WHERE a.registration_id=e.id);

UPDATE event_refund_sequence
SET next_number=max(next_number, COALESCE((SELECT max(number)+1 FROM event_refund_assignments),12001))
WHERE id=1;

CREATE TRIGGER event_refund_advance_sequence
AFTER INSERT ON event_refund_assignments
BEGIN
  UPDATE event_refund_sequence SET next_number=max(next_number,NEW.number+1) WHERE id=1;
END;

CREATE TRIGGER event_refund_preassign_on_registration
AFTER INSERT ON registrations
BEGIN
  INSERT INTO event_refund_assignments(registration_id,number)
  SELECT e.id,s.next_number FROM event_cash_refund_eligible e CROSS JOIN event_refund_sequence s
  WHERE e.id=NEW.id AND s.id=1 AND s.next_number<=99999;
END;

CREATE TRIGGER event_refund_preassign_on_eligibility_change
AFTER UPDATE OF data,payment_status,deposit_status ON registrations
BEGIN
  INSERT INTO event_refund_assignments(registration_id,number)
  SELECT e.id,s.next_number FROM event_cash_refund_eligible e CROSS JOIN event_refund_sequence s
  WHERE e.id=NEW.id AND s.id=1 AND s.next_number<=99999
    AND NOT EXISTS (SELECT 1 FROM event_refund_assignments a WHERE a.registration_id=e.id);
END;
