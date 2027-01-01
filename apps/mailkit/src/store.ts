import type { Loss } from "./webhook";

// --- Settings -----------------------------------------------------------------------------------

export type Sender = { senderName: string; fromEmail: string; replyTo: string; postalAddress: string; intro: string };
export type Connection = { segmentId: string; webhookId: string | null; webhookUrl: string | null; webhookSecret: string | null };
export type Settings = Sender & Connection;

/** Null until the settings are first saved. Nothing can be sent before that. */
export const loadSettings = (db: D1Database) =>
  db
    .prepare(
      `SELECT sender_name AS senderName, from_email AS fromEmail, reply_to AS replyTo, postal_address AS postalAddress, intro,
        segment_id AS segmentId, webhook_id AS webhookId, webhook_url AS webhookUrl, webhook_secret AS webhookSecret FROM settings`,
    )
    .first<Settings>();

export const saveSettings = (db: D1Database, s: Settings) =>
  db
    .prepare(
      `INSERT OR REPLACE INTO settings (id, sender_name, from_email, reply_to, postal_address, intro, segment_id, webhook_id, webhook_url, webhook_secret)
        VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(s.senderName, s.fromEmail, s.replyTo, s.postalAddress, s.intro, s.segmentId, s.webhookId, s.webhookUrl, s.webhookSecret)
    .run();

// --- Subscribers --------------------------------------------------------------------------------

export type SubscriberStatus = "pending" | "active" | "unsubscribed" | "bounced" | "complained" | "removed";
export type Subscriber = { id: string; email: string; status: SubscriberStatus; source: "form" | "import"; createdAt: number; confirmedAt: number | null; syncError: string | null };

const SUBSCRIBER = "SELECT id, email, status, source, created_at AS createdAt, confirmed_at AS confirmedAt, sync_error AS syncError FROM subscribers";
const MINUTE = 60_000;
const ASK_AGAIN_AFTER = 10 * MINUTE;
export const CONFIRM_WITHIN = 7 * 24 * 60 * MINUTE;

/**
 * Takes a sign-up and returns the token to confirm it with. Null when no email should go out: the address is
 * subscribed already, or was asked a moment ago. Someone who left stays out until they confirm.
 */
export const askToConfirm = (db: D1Database, email: string, now: number) =>
  db
    .prepare(
      `INSERT INTO subscribers (id, email, status, source, token, asked_at, created_at) VALUES (?1, ?2, 'pending', 'form', ?3, ?4, ?4)
        ON CONFLICT (email) DO UPDATE SET token = excluded.token, asked_at = excluded.asked_at
        WHERE status <> 'active' AND COALESCE(asked_at, 0) <= excluded.asked_at - ${ASK_AGAIN_AFTER}
        RETURNING token`,
    )
    .bind(crypto.randomUUID(), email, crypto.randomUUID(), now)
    .first<string>("token");

/** The email did not go out, so the person may ask again at once. */
export const forgetAsking = (db: D1Database, token: string) => db.prepare("UPDATE subscribers SET asked_at = 0 WHERE token = ?").bind(token).run();

const CONFIRMABLE = `token = ?1 AND (status = 'active' OR asked_at > ?2 - ${CONFIRM_WITHIN})`;

export const emailToConfirm = (db: D1Database, token: string, now: number) =>
  db.prepare(`SELECT email FROM subscribers WHERE ${CONFIRMABLE}`).bind(token, now).first<string>("email");

/** False when the link is unknown or too old. Confirming twice is fine. */
export async function confirmSubscriber(db: D1Database, token: string, now: number): Promise<boolean> {
  const sql = `UPDATE subscribers SET status = 'active', source = 'form', confirmed_at = ?2, synced = 0, sync_error = NULL WHERE ${CONFIRMABLE} AND status <> 'active'`;
  if ((await db.prepare(sql).bind(token, now).run()).meta.changes > 0) return true;
  return (await emailToConfirm(db, token, now)) !== null;
}

/** Adds people who agreed elsewhere. Anyone who left, or cannot be reached, stays as they are. Returns how many were added. */
export async function importSubscribers(db: D1Database, emails: string[], now: number): Promise<number> {
  const sql = `INSERT INTO subscribers (id, email, status, source, created_at, confirmed_at, synced)
      SELECT lower(hex(randomblob(16))), value, 'active', 'import', ?2, ?2, 0 FROM json_each(?1) WHERE true
      ON CONFLICT (email) DO UPDATE SET status = 'active', source = 'import', confirmed_at = ?2, synced = 0 WHERE status = 'pending'
      RETURNING 1`;
  return (await db.prepare(sql).bind(JSON.stringify(emails), now).all()).results.length;
}

const PAGE_SIZE = 50;

/** One page of the subscribers, newest first. A page past the end is the last one. */
export async function listSubscribers(db: D1Database, search: string, wanted: number) {
  const match = "instr(email, ?1) > 0 AND status <> 'removed'";
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM subscribers WHERE ${match}`).bind(search).first<number>("n");
  const pages = Math.max(1, Math.ceil(total! / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  const { results } = await db.prepare(`${SUBSCRIBER} WHERE ${match} ORDER BY created_at DESC, id LIMIT ?2 OFFSET ?3`).bind(search, PAGE_SIZE, (page - 1) * PAGE_SIZE).all<Subscriber>();
  return { subscribers: results, page, pages };
}

export const allSubscribers = async (db: D1Database) => (await db.prepare(`${SUBSCRIBER} WHERE status <> 'removed' ORDER BY created_at, id`).all<Subscriber>()).results;
/** Mails them no more. The cron deletes them, in Resend and then here. */
export const removeSubscriber = (db: D1Database, id: string) =>
  db.prepare("UPDATE subscribers SET status = 'removed', token = NULL, synced = 0, sync_error = NULL WHERE id = ?").bind(id).run();
export const deleteRemoved = (db: D1Database, id: string) => db.prepare("DELETE FROM subscribers WHERE id = ? AND status = 'removed'").bind(id).run();
export const countActive = async (db: D1Database) => (await db.prepare("SELECT COUNT(*) AS n FROM subscribers WHERE status = 'active'").first<number>("n"))!;

/**
 * Stops mailing them. An event from before they last confirmed is old news: they came back since.
 * Resend already knows who opted out there. The rest it has yet to hear.
 */
export const recordLoss = (db: D1Database, { emails, status, at }: Loss) =>
  db
    .prepare(
      `UPDATE subscribers SET status = ?2, token = NULL, synced = ?3, sync_error = NULL
        WHERE email IN (SELECT lower(value) FROM json_each(?1)) AND status = 'active' AND confirmed_at <= ?4`,
    )
    .bind(JSON.stringify(emails), status, status === "unsubscribed" ? 1 : 0, at)
    .run();

/** The ones Resend refused before come last, so that they hold up nobody. */
export const unsynced = async (db: D1Database, limit: number) =>
  (await db.prepare(`${SUBSCRIBER} WHERE synced = 0 ORDER BY sync_error IS NOT NULL, created_at LIMIT ?`).bind(limit).all<Subscriber>()).results;

/** Only if the status is still the one Resend was told. */
export const markSynced = (db: D1Database, { id, status }: Subscriber) =>
  db.prepare("UPDATE subscribers SET synced = 1, sync_error = NULL WHERE id = ? AND status = ?").bind(id, status).run();
export const markRefused = (db: D1Database, id: string, reason: string) => db.prepare("UPDATE subscribers SET sync_error = ? WHERE id = ?").bind(reason, id).run();
export const markOptedOut = (db: D1Database, id: string) => db.prepare("UPDATE subscribers SET status = 'unsubscribed', synced = 1, sync_error = NULL WHERE id = ? AND source = 'import'").bind(id).run();

export const forgetUnconfirmed = (db: D1Database, now: number) =>
  db.prepare("DELETE FROM subscribers WHERE status = 'pending' AND max(asked_at, created_at) < ?").bind(now - CONFIRM_WITHIN).run();

// --- Campaigns ----------------------------------------------------------------------------------

export type Draft = { subject: string; body: string };
export type Campaign = Draft & {
  id: string;
  status: "draft" | "sending" | "sent";
  broadcastId: string | null;
  error: string | null;
  recipients: number | null;
  createdAt: number;
  sentAt: number | null;
};

const CAMPAIGN = "SELECT id, subject, body, status, broadcast_id AS broadcastId, error, recipients, created_at AS createdAt, sent_at AS sentAt FROM campaigns";
const CAMPAIGNS_A_PAGE = 20;

export async function listCampaigns(db: D1Database, wanted: number) {
  const total = await db.prepare("SELECT COUNT(*) AS n FROM campaigns").first<number>("n");
  const pages = Math.max(1, Math.ceil(total! / CAMPAIGNS_A_PAGE));
  const page = Math.min(wanted, pages);
  const { results } = await db.prepare(`${CAMPAIGN} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`).bind(CAMPAIGNS_A_PAGE, (page - 1) * CAMPAIGNS_A_PAGE).all<Campaign>();
  return { campaigns: results, page, pages };
}

export const campaignFor = (db: D1Database, id: string) => db.prepare(`${CAMPAIGN} WHERE id = ?`).bind(id).first<Campaign>();
export const campaignsToSend = async (db: D1Database) => (await db.prepare(`${CAMPAIGN} WHERE status = 'sending' ORDER BY created_at`).all<Campaign>()).results;

export async function createCampaign(db: D1Database, { subject, body }: Draft, now: number): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO campaigns (id, subject, body, created_at) VALUES (?, ?, ?, ?)").bind(id, subject, body, now).run();
  return id;
}

// Each of these changes nothing, and says so, unless the campaign is still in the state it starts from.
const changed = async (statement: D1PreparedStatement) => (await statement.run()).meta.changes > 0;

export const updateDraft = (db: D1Database, id: string, { subject, body }: Draft) =>
  changed(db.prepare("UPDATE campaigns SET subject = ?, body = ?, error = NULL WHERE id = ? AND status = 'draft'").bind(subject, body, id));
export const deleteCampaign = (db: D1Database, id: string) => changed(db.prepare("DELETE FROM campaigns WHERE id = ? AND status <> 'sending'").bind(id));
export const requestSending = (db: D1Database, id: string) => changed(db.prepare("UPDATE campaigns SET status = 'sending', error = NULL WHERE id = ? AND status = 'draft'").bind(id));
/** Only until there is a broadcast. After that it may be on its way. */
export const cancelSending = (db: D1Database, id: string) =>
  changed(db.prepare("UPDATE campaigns SET status = 'draft' WHERE id = ? AND status = 'sending' AND broadcast_id IS NULL").bind(id));
export const attachBroadcast = (db: D1Database, id: string, broadcastId: string) =>
  changed(
    db
      .prepare("UPDATE campaigns SET broadcast_id = ?, recipients = (SELECT COUNT(*) FROM subscribers WHERE status = 'active' AND synced = 1) WHERE id = ? AND status = 'sending' AND broadcast_id IS NULL")
      .bind(broadcastId, id),
  );
export const finishSending = (db: D1Database, id: string, now: number) => changed(db.prepare("UPDATE campaigns SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'sending'").bind(now, id));
/** Back to a draft that says why. Never call it once the broadcast may have left. */
export const giveUpSending = (db: D1Database, id: string, error: string) =>
  changed(db.prepare("UPDATE campaigns SET status = 'draft', broadcast_id = NULL, recipients = NULL, error = ? WHERE id = ? AND status = 'sending'").bind(error, id));
