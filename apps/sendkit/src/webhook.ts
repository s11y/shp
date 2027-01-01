import { z } from "zod";

const TOLERANCE_SECONDS = 300;
const enc = new TextEncoder();
const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Whether Resend signed this body. The scheme is Svix's: https://docs.svix.com/receiving/verifying-payloads/how-manual */
export async function isSigned(secret: string, headers: Headers, body: string, now: number): Promise<boolean> {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures || !(Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS)) return false;
  const key = await crypto.subtle.importKey("raw", bytes(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const signature of signatures.split(" ")) {
    const [version, value] = signature.split(",");
    if (version !== "v1" || !value) continue;
    try {
      if (await crypto.subtle.verify("HMAC", key, bytes(value), enc.encode(`${id}.${timestamp}.${body}`))) return true;
    } catch {
      // Not base64.
    }
  }
  return false;
}

const Event = z.discriminatedUnion("type", [
  z.object({ type: z.literal("contact.updated"), created_at: z.string(), data: z.object({ email: z.string(), unsubscribed: z.boolean() }) }),
  z.object({ type: z.literal("email.bounced"), created_at: z.string(), data: z.object({ to: z.array(z.string()), bounce: z.object({ type: z.string() }) }) }),
  z.object({ type: z.enum(["email.complained", "email.suppressed"]), created_at: z.string(), data: z.object({ to: z.array(z.string()) }) }),
]);

export type Loss = { emails: string[]; status: "unsubscribed" | "bounced" | "complained"; at: number };

/** Who can no longer be mailed because of this event, or null when it says nothing about that. */
export function lossIn(body: string): Loss | null {
  const event = Event.safeParse(JSON.parse(body)).data;
  if (!event) return null;
  const at = Date.parse(event.created_at);
  switch (event.type) {
    case "contact.updated":
      return event.data.unsubscribed ? { emails: [event.data.email], status: "unsubscribed", at } : null;
    case "email.bounced":
      return event.data.bounce.type === "Permanent" ? { emails: event.data.to, status: "bounced", at } : null;
    case "email.suppressed":
      return { emails: event.data.to, status: "bounced", at };
    case "email.complained":
      return { emails: event.data.to, status: "complained", at };
  }
}
