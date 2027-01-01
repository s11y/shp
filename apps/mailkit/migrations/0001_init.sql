-- One row. The last four columns are what mailkit made in Resend when the settings were saved.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sender_name TEXT NOT NULL,
  from_email TEXT NOT NULL,
  reply_to TEXT NOT NULL,
  postal_address TEXT NOT NULL,
  intro TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  webhook_id TEXT,
  webhook_url TEXT,
  webhook_secret TEXT
);

-- Times are in milliseconds. `token` is in the link of the last confirmation email, sent at `asked_at`.
-- 'removed' is one the operator deleted: the row goes once Resend has forgotten the address.
-- `synced` is 0 while Resend has yet to hear of the status. `sync_error` is why Resend refused it.
CREATE TABLE subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'unsubscribed', 'bounced', 'complained', 'removed')),
  source TEXT NOT NULL CHECK (source IN ('form', 'import')),
  token TEXT UNIQUE,
  asked_at INTEGER,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  synced INTEGER NOT NULL DEFAULT 1 CHECK (synced IN (0, 1)),
  sync_error TEXT
);
CREATE INDEX subscribers_created ON subscribers (created_at);
CREATE INDEX subscribers_unsynced ON subscribers (created_at) WHERE synced = 0;

-- `broadcast_id` is the draft in Resend. Once it is stored, only Resend knows whether the mail went out.
-- `error` is why the last attempt to send was given up.
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent')),
  broadcast_id TEXT,
  error TEXT,
  recipients INTEGER,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  CHECK (status <> 'draft' OR broadcast_id IS NULL),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);
CREATE INDEX campaigns_created ON campaigns (created_at);
