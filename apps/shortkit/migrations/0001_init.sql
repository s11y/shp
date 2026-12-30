-- id is the gateway's user id.
CREATE TABLE owners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

-- The slug is the address people were given, so it never changes. created_at is in milliseconds.
CREATE TABLE links (
  slug TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners (id),
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX links_owner ON links (owner_id, created_at);

-- One row per link per hour since the epoch.
CREATE TABLE clicks (
  slug TEXT NOT NULL REFERENCES links (slug) ON DELETE CASCADE,
  hour INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (slug, hour)
) WITHOUT ROWID;
