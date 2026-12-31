-- The logo is now a picture imported by the administrator, stored as a small data: URL. The HTTPS
-- addresses saved before stay valid. varchar(600) to text keeps every value and rewrites no row.
ALTER TABLE organization ALTER COLUMN workspace_logo_url TYPE text;
