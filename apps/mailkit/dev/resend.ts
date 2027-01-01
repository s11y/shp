// Stands in for Resend in local dev. It delivers nothing and prints every email, with its links.
// It also runs the cron, which `wrangler dev` does not do by itself.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { fakeResend } from "./fake-resend.ts";

const PORT = 8789;
const CRON_PORT = 8790;
const resend = fakeResend();
resend.onSend = ({ to, from, subject, html }) => {
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => `  ${m[1]}`);
  console.log(`\nTo: ${to}\nFrom: ${from}\nSubject: ${subject}\n${links.join("\n")}`);
};

createServer(async (req, res) => {
  const body = await text(req);
  const request = new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: body || undefined });
  const answer = await resend.handle(request);
  res.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text());
}).listen(PORT, () => console.log(`Resend stand-in on http://localhost:${PORT}. Verified domain: example.com`));

// A second copy of mailkit on the same local database, only for its cron.
const cron = spawn("wrangler", ["dev", "-c", "dev/web.local.jsonc", "--persist-to", ".wrangler/dev", "--port", String(CRON_PORT), "--inspector-port", "0"], { stdio: ["ignore", "ignore", "inherit"] });
process.on("exit", () => cron.kill());
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit());
setInterval(() => void fetch(`http://localhost:${CRON_PORT}/cdn-cgi/handler/scheduled`).catch(() => {}), 10_000);
