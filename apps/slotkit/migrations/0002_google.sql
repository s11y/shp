-- A host's Google account. A disconnected row stays, so that connecting again reuses its calendar.
CREATE TABLE google_accounts (
  host_id TEXT PRIMARY KEY REFERENCES hosts(id),
  refresh_token TEXT, -- NULL while disconnected. Useless without the client secret, which only the Worker has.
  calendar_id TEXT NOT NULL, -- the "Slotkit" calendar that bookings are written to
  read_ids TEXT NOT NULL, -- JSON array of the calendars whose busy times count
  busy TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  read_error TEXT, -- reading and writing fail separately, so neither clears the other's error
  write_error TEXT
);

-- 1 when Google reflects the row's current state.
ALTER TABLE bookings ADD COLUMN google_synced INTEGER NOT NULL DEFAULT 0;
