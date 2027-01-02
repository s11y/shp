import { loadSettings, recordLoss } from "../../src/store";
import { isSigned, lossIn } from "../../src/webhook";
import type { Route } from "./+types/webhook";

export async function action({ request, context: { env } }: Route.ActionArgs) {
  const secret = (await loadSettings(env.DB))?.webhookSecret;
  const body = await request.text();
  if (!secret || !(await isSigned(secret, request.headers, body, Date.now()))) return new Response("Unauthorized", { status: 401 });
  const loss = lossIn(body);
  if (loss) await recordLoss(env.DB, loss);
  return new Response("ok");
}
