-- Every *_at column is epoch milliseconds.
CREATE TABLE hosts (
  id TEXT PRIMARY KEY, -- the gateway's user id
  name TEXT NOT NULL,
  feed_token TEXT NOT NULL UNIQUE
);

-- An external calendar, read through its iCal URL. `busy` keeps the last good read.
CREATE TABLE calendars (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL REFERENCES hosts(id),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  busy TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  error TEXT
);
CREATE INDEX calendars_host ON calendars(host_id);

CREATE TABLE booking_pages (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL REFERENCES hosts(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  location TEXT NOT NULL,
  rules TEXT NOT NULL,
  is_open INTEGER NOT NULL
);
CREATE INDEX booking_pages_host ON booking_pages(host_id);

CREATE TABLE polls (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL REFERENCES hosts(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  location TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  options TEXT NOT NULL, -- JSON array of start times
  created_at INTEGER NOT NULL
);
CREATE INDEX polls_host ON polls(host_id);

CREATE TABLE poll_answers (
  id TEXT PRIMARY KEY, -- held by the respondent in a cookie, so that they can edit the answer
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  comment TEXT NOT NULL,
  votes TEXT NOT NULL, -- JSON object: start time -> yes | maybe | no
  created_at INTEGER NOT NULL
);
CREATE INDEX poll_answers_poll ON poll_answers(poll_id);

-- Every confirmed time, from a booking page or from a poll. A poll is decided when it has a live row here.
CREATE TABLE bookings (
  id TEXT PRIMARY KEY, -- also the guest's private link
  host_id TEXT NOT NULL REFERENCES hosts(id),
  page_id TEXT,
  poll_id TEXT,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  note TEXT NOT NULL,
  cancelled_at INTEGER
);
CREATE INDEX bookings_host_start ON bookings(host_id, start_at);
CREATE UNIQUE INDEX bookings_one_per_poll ON bookings(poll_id) WHERE poll_id IS NOT NULL AND cancelled_at IS NULL;
