-- Each booking page now decides this, in its rules. Saved busy times say which of them are all-day events.
ALTER TABLE google_accounts DROP COLUMN skip_all_day;
ALTER TABLE calendars DROP COLUMN skip_all_day;
