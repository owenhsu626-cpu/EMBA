ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'manager'
 CHECK(role IN ('manager','reconciliation'));
