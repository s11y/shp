import { readInquiry } from "./inquiry.ts";

const FROM = { name: "shp-app.com", email: "contact@shp-app.com" };

const reply = (status: number, message: string) => new Response(message, { status, headers: { "cache-control": "no-store" } });

// Requests for the site's own files never get here.
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/contact") return env.ASSETS.fetch(request);
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });

    const { success } = await env.CONTACT_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
    if (!success) return reply(429, "続けて送信されたため、受け付けられませんでした。1 分ほど待ってから、もう一度お試しください。");

    const form = await request.formData().catch(() => null);
    if (!form) return reply(400, "送信内容を読み取れませんでした。");
    const read = readInquiry(form);
    if (!read.ok) return reply(400, read.error);

    const sent = "送信しました。お問い合わせありがとうございます。";
    if (read.bot) return reply(200, sent);

    const { name, email, message } = read.inquiry;
    try {
      await env.EMAIL.send({
        from: FROM,
        to: env.CONTACT_TO,
        replyTo: email,
        subject: "shp-app.com へのお問い合わせ",
        text: `お名前: ${name}\nメールアドレス: ${email}\n\n${message}\n`,
      });
    } catch (error) {
      console.error("failed to send an inquiry", error);
      return reply(502, "送信できませんでした。時間をおいて、もう一度お試しください。");
    }
    return reply(200, sent);
  },
} satisfies ExportedHandler<Env>;
