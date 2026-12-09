-- Apply only to the disposable staging database from wrangler.staging.jsonc.
UPDATE settings SET closes_at='2026-01-01T00:00:00Z' WHERE id=1;
INSERT OR IGNORE INTO registrations
  (id,submission_key,data,created_at,updated_at,payment_status,ticket, table_number)
VALUES
  ('DEMO-REFUND','demo-refund','{"name":"測試校友","registrationType":"individual","attendeeType":"alumni","grade":"112","group":"企業管理組","phone":"0900001122","email":"refund-demo@example.invalid","diet":"葷食","companion":false,"companionCount":0,"depositChoice":"全額現場退還（現金）","sponsor":false}',datetime('now'),datetime('now'),'confirmed','demo-ticket-1','A12'),
  ('DEMO-NO-REFUND','demo-no-refund','{"name":"測試校友","registrationType":"individual","attendeeType":"alumni","grade":"113","group":"行銷組","phone":"0900003344","email":"gift-demo@example.invalid","diet":"素食","companion":false,"companionCount":0,"depositChoice":"轉作公益愛心（全數代捐至社福公益團體）","sponsor":false}',datetime('now'),datetime('now'),'confirmed','demo-ticket-2','B08'),
  ('DEMO-TEACHER','demo-teacher','{"name":"測試師長","registrationType":"guest","attendeeType":"teacher","phone":"0900005566","email":"teacher-demo@example.invalid","title":"教授","diet":"葷食","companion":false,"companionCount":0,"depositChoice":"免收保證金","sponsor":false}',datetime('now'),datetime('now'),'pending','demo-ticket-3','貴賓桌 1'),
  ('DEMO-RECON','demo-recon','{"name":"測試待對帳","registrationType":"individual","attendeeType":"alumni","grade":"114","group":"財務金融組","phone":"0900007788","email":"pending-demo@example.invalid","diet":"葷食","companion":false,"companionCount":0,"depositChoice":"全額現場退還（現金）","sponsor":false}',datetime('now'),datetime('now'),'pending','demo-ticket-4','C02');
