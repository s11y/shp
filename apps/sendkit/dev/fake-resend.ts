// Resend, in memory: the endpoints of src/resend.ts, as its documentation describes them. For tests and local dev.

type Contact = { email: string; unsubscribed: boolean; segments: Set<string> };
type Broadcast = { id: string; segment_id: string; from: string; subject: string; html: string; status: "draft" | "sent" };
export type SentEmail = { to: string; from: string; subject: string; html: string };
type Refusal = { status: number; message: string };

export function fakeResend() {
  const r = {
    domains: [{ name: "example.com", status: "verified" }, { name: "new.example", status: "pending" }],
    contacts: new Map<string, Contact>(),
    broadcasts: new Map<string, Broadcast>(),
    webhooks: [] as { id: string; endpoint: string }[],
    /** Every email that reached someone. */
    sent: [] as SentEmail[],
    /** Says what to refuse, by "METHOD /path". The request then does nothing. */
    refuse: (_call: string): Refusal | undefined => undefined,
    /** Like `refuse`, but after the request has done its work: the answer is lost. */
    lose: (_call: string): boolean => false,
    calls: [] as string[],
    onSend: (_email: SentEmail) => {},
    handle,
  };
  const once = new Set<string>();
  let ids = 0;
  const deliver = (email: SentEmail) => (r.sent.push(email), r.onSend(email));

  async function handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const name = `${request.method} ${decodeURIComponent(pathname)}`;
    r.calls.push(name);
    const refusal = r.refuse(name);
    if (refusal) return Response.json({ message: refusal.message }, { status: refusal.status });
    const answer = await work(request, pathname.split("/").slice(1).map(decodeURIComponent));
    return r.lose(name) ? Response.json({ message: "lost" }, { status: 500 }) : answer;
  }

  async function work(request: Request, [collection, id, sub, subId]: string[]): Promise<Response> {
    const { method } = request;
    const missing = () => Response.json({ message: "Not found" }, { status: 404 });
    const body = method === "POST" || method === "PATCH" ? ((await request.json().catch(() => ({}))) as any) : {};
    switch (`${method} ${collection}`) {
      case "GET domains":
        return Response.json({ data: r.domains });
      case "POST segments":
        return sub ? missing() : Response.json({ id: `segment-${++ids}` });
      case "POST webhooks": {
        const webhook = { id: `webhook-${++ids}`, endpoint: body.endpoint };
        r.webhooks.push(webhook);
        return Response.json({ id: webhook.id, signing_secret: `whsec_${btoa("secret of the webhook")}` });
      }
      case "PATCH webhooks": {
        const webhook = r.webhooks.find((w) => w.id === id);
        if (!webhook) return missing();
        webhook.endpoint = body.endpoint;
        return Response.json({ id });
      }
      case "POST emails": {
        const key = request.headers.get("idempotency-key");
        if (!key || !once.has(key)) deliver({ to: body.to[0], from: body.from, subject: body.subject, html: body.html });
        if (key) once.add(key);
        return Response.json({ id: `email-${++ids}` });
      }
      case "POST broadcasts": {
        if (!id) {
          const broadcast: Broadcast = { id: `broadcast-${++ids}`, segment_id: body.segment_id, from: body.from, subject: body.subject, html: body.html, status: "draft" };
          r.broadcasts.set(broadcast.id, broadcast);
          return Response.json({ id: broadcast.id });
        }
        const broadcast = r.broadcasts.get(id);
        if (!broadcast || sub !== "send") return missing();
        // The documentation does not say that a second send is refused, so this one goes out again.
        broadcast.status = "sent";
        for (const c of r.contacts.values()) {
          if (c.unsubscribed || !c.segments.has(broadcast.segment_id)) continue;
          deliver({ to: c.email, from: broadcast.from, subject: broadcast.subject, html: broadcast.html.replaceAll("{{{RESEND_UNSUBSCRIBE_URL}}}", `https://unsubscribe.resend.example/${c.email}`) });
        }
        return Response.json({ id });
      }
      case "GET broadcasts": {
        const broadcast = r.broadcasts.get(id!);
        return broadcast ? Response.json(broadcast) : missing();
      }
      case "POST contacts": {
        if (!id) {
          if (r.contacts.has(body.email)) return Response.json({ message: "Contact already exists" }, { status: 409 });
          r.contacts.set(body.email, { email: body.email, unsubscribed: body.unsubscribed, segments: new Set(body.segments.map((s: { id: string }) => s.id)) });
          return Response.json({ id: `contact-${++ids}` });
        }
        const contact = r.contacts.get(id);
        if (!contact || sub !== "segments" || !subId) return missing();
        contact.segments.add(subId);
        return Response.json({ id });
      }
      case "GET contacts": {
        const contact = r.contacts.get(id!);
        return contact ? Response.json({ email: contact.email, unsubscribed: contact.unsubscribed }) : missing();
      }
      case "PATCH contacts": {
        const contact = r.contacts.get(id!);
        if (!contact) return missing();
        contact.unsubscribed = body.unsubscribed;
        return Response.json({ id });
      }
      case "DELETE contacts":
        return r.contacts.delete(id!) ? Response.json({ deleted: true }) : missing();
      default:
        return missing();
    }
  }
  return r;
}
export type FakeResend = ReturnType<typeof fakeResend>;
