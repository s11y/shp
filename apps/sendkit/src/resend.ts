// The parts of Resend's API that sendkit uses. https://resend.com/docs/api-reference
import { z } from "zod";

export class ResendError extends Error {
  /** 0 when Resend could not be reached. */
  constructor(readonly status: number, message: string) {
    super(message);
  }
  /** Worth trying again later. Everything else is refused until something is changed. */
  get passing() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

const Id = z.object({ id: z.string() });
const Domains = z.object({ data: z.array(z.object({ name: z.string(), status: z.string() })) });
const Contact = z.object({ unsubscribed: z.boolean() });
const Webhook = z.object({ id: z.string(), signing_secret: z.string() });
const Broadcast = z.object({ status: z.string() });

export type Email = { from: string; replyTo: string; subject: string; html: string };
const wire = ({ from, replyTo, subject, html }: Email) => ({ from, subject, html, ...(replyTo && { reply_to: replyTo }) });

const EVENTS = ["contact.updated", "email.bounced", "email.complained", "email.suppressed"];

export type Resend = ReturnType<typeof resend>;

export function resend(env: Env) {
  const key = env.RESEND_API_KEY;
  if (!key) return null;

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${env.RESEND_API_URL ?? "https://api.resend.com"}${path}`, {
        method,
        headers: { authorization: `Bearer ${key}`, "user-agent": "sendkit", "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ResendError(0, "Resend に接続できませんでした");
    }
    const answer: unknown = await res.json().catch(() => null);
    if (res.ok) return answer;
    const { data } = z.object({ message: z.string() }).safeParse(answer);
    throw new ResendError(res.status, data?.message ?? `Resend がエラーを返しました（${res.status}）`);
  }
  const contact = (email: string) => `/contacts/${encodeURIComponent(email)}`;
  const orNull = (error: unknown) => {
    if (error instanceof ResendError && error.status === 404) return null;
    throw error;
  };

  return {
    domains: async () => Domains.parse(await call("GET", "/domains?limit=100")).data,
    createSegment: async (name: string) => Id.parse(await call("POST", "/segments", { name })).id,
    createWebhook: async (endpoint: string) => Webhook.parse(await call("POST", "/webhooks", { endpoint, events: EVENTS })),
    moveWebhook: (id: string, endpoint: string) => call("PATCH", `/webhooks/${id}`, { endpoint, events: EVENTS, status: "enabled" }),

    /** Whether the address has opted out in Resend, or null when Resend does not have it. */
    optedOut: async (email: string) => {
      const found = await call("GET", contact(email)).catch(orNull);
      return found === null ? null : Contact.parse(found).unsubscribed;
    },
    createContact: (email: string, segmentId: string) => call("POST", "/contacts", { email, unsubscribed: false, segments: [{ id: segmentId }] }),
    setOptedOut: (email: string, unsubscribed: boolean) => call("PATCH", contact(email), { unsubscribed }),
    addToSegment: (email: string, segmentId: string) => call("POST", `${contact(email)}/segments/${segmentId}`),
    deleteContact: (email: string) => call("DELETE", contact(email)).catch(orNull),

    /** One email to one person. Repeating it with the same `once` within a day sends nothing more. */
    send: (to: string, email: Email, once: string) => call("POST", "/emails", { ...wire(email), to: [to] }, { "idempotency-key": once }),

    /** A draft. It reaches nobody until `sendBroadcast`. */
    createBroadcast: async (segmentId: string, email: Email) => Id.parse(await call("POST", "/broadcasts", { ...wire(email), segment_id: segmentId, name: email.subject })).id,
    isDraft: async (id: string) => Broadcast.parse(await call("GET", `/broadcasts/${id}`)).status === "draft",
    sendBroadcast: (id: string) => call("POST", `/broadcasts/${id}/send`, {}),
  };
}
