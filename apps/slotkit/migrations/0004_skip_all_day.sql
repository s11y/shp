-- 1 when all-day events leave their days open.
ALTER TABLE google_accounts ADD COLUMN skip_all_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE calendars ADD COLUMN skip_all_day INTEGER NOT NULL DEFAULT 0;
