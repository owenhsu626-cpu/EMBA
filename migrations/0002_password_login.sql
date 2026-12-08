ALTER TABLE admins ADD COLUMN password_hash TEXT;
DELETE FROM sessions;
DELETE FROM login_codes;
