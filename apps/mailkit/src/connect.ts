import type { Resend } from "./resend";
import type { Connection, Settings } from "./store";

/**
 * Makes what mailkit needs in Resend, and keeps what is there from the last time. Returns why it cannot when the
 * domain of `fromEmail` is not ready.
 */
export async function connect(client: NonNullable<Resend>, fromEmail: string, origin: string, current: Settings | null): Promise<Connection | { refused: string }> {
  const domain = fromEmail.split("@")[1]!;
  const known = (await client.domains()).find((d) => d.name.toLowerCase() === domain);
  if (!known) return { refused: `${domain} は Resend に登録されていません。先に Resend でドメインを追加してください` };
  if (known.status !== "verified") return { refused: `${domain} は Resend での確認がまだ終わっていません` };

  const segmentId = current?.segmentId ?? (await client.createSegment("mailkit"));
  const webhookUrl = `${origin}/webhooks/resend`;
  const kept = { segmentId, webhookId: current?.webhookId ?? null, webhookUrl: current?.webhookUrl ?? null, webhookSecret: current?.webhookSecret ?? null };
  // Resend cannot reach a local address, so there is no webhook in local dev.
  if (!origin.startsWith("https:") || kept.webhookUrl === webhookUrl) return kept;
  if (kept.webhookId) {
    await client.moveWebhook(kept.webhookId, webhookUrl);
    return { ...kept, webhookUrl };
  }
  const made = await client.createWebhook(webhookUrl);
  return { segmentId, webhookId: made.id, webhookUrl, webhookSecret: made.signing_secret };
}
