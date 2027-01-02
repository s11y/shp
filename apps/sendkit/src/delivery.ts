// What the cron does every minute. It is the only thing that copies subscribers to Resend and sends campaigns,
// so two of them never race. Every step can be cut off and run again.
import { renderCampaign } from "./email";
import { resend, ResendError, type Resend } from "./resend";
import {
  attachBroadcast, campaignsToSend, deleteRemoved, finishSending, forgetUnconfirmed, giveUpSending, loadSettings, markOptedOut, markRefused, markSynced, unsynced,
  type Campaign, type Settings, type Subscriber,
} from "./store";

// Shorter than the minute until the next run.
const BUDGET = 40_000;
const BATCH = 50;

/** `waiting`: try again next minute. `refused`: no use until the operator changes something. */
type Progress = { state: "done" } | { state: "waiting" } | { state: "refused"; reason: string };
type Client = NonNullable<Resend>;

export async function runDelivery(env: Env, now: number): Promise<void> {
  await forgetUnconfirmed(env.DB, now);
  const settings = await loadSettings(env.DB);
  const client = resend(env);
  if (!settings || !client) return;
  const synced = await syncSubscribers(env.DB, client, settings.segmentId, Date.now() + BUDGET);
  for (const campaign of await campaignsToSend(env.DB)) await advance(env.DB, client, settings, campaign, synced);
}

async function syncSubscribers(db: D1Database, client: Client, segmentId: string, deadline: number): Promise<Progress> {
  const refused = new Map<string, string>();
  for (;;) {
    const batch = (await unsynced(db, BATCH + refused.size)).filter((s) => !refused.has(s.id));
    if (batch.length === 0) break;
    for (const subscriber of batch) {
      if (Date.now() > deadline) return { state: "waiting" };
      try {
        await tell(db, client, segmentId, subscriber);
      } catch (error) {
        if (!(error instanceof ResendError)) throw error;
        if (error.passing) return { state: "waiting" };
        // The key itself is bad. It says nothing about this subscriber.
        if (error.status === 401 || error.status === 403) return { state: "refused", reason: error.message };
        await markRefused(db, subscriber.id, error.message);
        refused.set(subscriber.id, error.message);
        // So many in one run is not about the addresses.
        if (refused.size >= 10) return { state: "refused", reason: error.message };
      }
    }
  }
  if (refused.size === 0) return { state: "done" };
  return { state: "refused", reason: `${refused.size}人を Resend に登録できませんでした（${[...refused.values()][0]}）。購読者の画面で確認してください` };
}

/** Makes Resend agree with the subscriber's status. */
async function tell(db: D1Database, client: Client, segmentId: string, subscriber: Subscriber) {
  const { email, status, source } = subscriber;
  if (status === "removed") {
    await client.deleteContact(email);
    return void (await deleteRemoved(db, subscriber.id));
  }
  const optedOut = await client.optedOut(email);
  if (status !== "active") {
    if (optedOut === false) await client.setOptedOut(email, true);
  } else if (optedOut === null) {
    await client.createContact(email, segmentId);
  } else if (optedOut && source === "import") {
    // They left a list of the same Resend account. Only they can undo that, not a file.
    await markOptedOut(db, subscriber.id);
    return;
  } else {
    if (optedOut) await client.setOptedOut(email, false);
    await client.addToSegment(email, segmentId);
  }
  await markSynced(db, subscriber);
}

async function advance(db: D1Database, client: Client, settings: Settings, campaign: Campaign, synced: Progress) {
  let { broadcastId } = campaign;
  if (!broadcastId) {
    if (synced.state === "waiting") return;
    if (synced.state === "refused") return void (await giveUpSending(db, campaign.id, synced.reason));
    try {
      broadcastId = await client.createBroadcast(settings.segmentId, renderCampaign(settings, campaign));
    } catch (error) {
      return giveUpIfRefused(db, campaign.id, error);
    }
    // Cancelled in the meantime: the draft stays in Resend, unsent.
    if (!(await attachBroadcast(db, campaign.id, broadcastId))) return;
  }
  try {
    // A run that was cut off may have sent it. Resend knows.
    if (await client.isDraft(broadcastId)) await client.sendBroadcast(broadcastId);
  } catch (error) {
    if (!(error instanceof ResendError)) throw error;
    if (error.passing) return;
    // The refusal may be because it has just left. It goes back to a draft only when Resend says it has not.
    const unsent = await client.isDraft(broadcastId).catch(() => null);
    if (unsent === null) return;
    if (unsent) return void (await giveUpSending(db, campaign.id, error.message));
  }
  await finishSending(db, campaign.id, Date.now());
}

async function giveUpIfRefused(db: D1Database, id: string, error: unknown) {
  if (!(error instanceof ResendError)) throw error;
  if (!error.passing) await giveUpSending(db, id, error.message);
}
