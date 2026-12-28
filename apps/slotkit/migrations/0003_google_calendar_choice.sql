-- The host now chooses which of their own calendars gets the bookings, and `google_accounts.calendar_id` is that choice.
-- Tokens from before lack the permission to write there, so those hosts have to connect again.
DELETE FROM google_accounts;

-- The calendar that holds the booking's event. NULL until it is written.
ALTER TABLE bookings ADD COLUMN google_calendar_id TEXT;
