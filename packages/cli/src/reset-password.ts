// `shp reset-password <email>`: issues a new one-time password for an operator who cannot log in,
// for example the owner right after the move from the old Stagekit. It ends that operator's sessions.
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { d1Execute, sqlString } from "./cloud.ts";
import type { Ctx } from "./commands.ts";
import { writeGatewayConfig } from "./gateway.ts";
import { must } from "./runner.ts";
import { requireState } from "./state.ts";

// Same alphabet and length as the members screen (apps/gateway/src/auth/members.ts): no 0/O, 1/l/I.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const LENGTH = 16;

export function generatePassword(): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < LENGTH) {
    for (const byte of randomBytes(32)) if (byte < limit && out.length < LENGTH) out += ALPHABET[byte % ALPHABET.length];
  }
  return out;
}

export async function resetPassword(ctx: Ctx, rawEmail: string, password: string = generatePassword()): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  must(ctx.runner, ["whoami"]);
  const state = requireState(ctx.runner, ctx);
  const config = writeGatewayConfig(ctx, state, []);
  const user = d1Execute(ctx.runner, config, `SELECT id FROM users WHERE email = ${sqlString(email)}`)[0] as { id: string } | undefined;
  if (!user) throw new Error(`No operator with the email ${email} in the gateway.`);
  const hasPassword = d1Execute(ctx.runner, config, `SELECT id FROM account WHERE user_id = ${sqlString(user.id)} AND provider_id = 'credential'`).length > 0;
  if (!hasPassword) throw new Error(`${email} has no password login to reset.`);

  const hash = await hashPassword(password);
  d1Execute(
    ctx.runner,
    config,
    `UPDATE account SET password = ${sqlString(hash)}, updated_at = ${Date.now()} WHERE user_id = ${sqlString(user.id)} AND provider_id = 'credential'; ` +
      `DELETE FROM session WHERE user_id = ${sqlString(user.id)}`,
  );
  ctx.log(`New password for ${email} (shown once; change it from アカウント after logging in):\n\n  ${password}\n`);
}
