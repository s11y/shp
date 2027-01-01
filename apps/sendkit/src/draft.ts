import { z } from "zod";
import type { Draft } from "./store";

export const DraftForm = z.object({
  // Resend would fill in {{{…}}}.
  subject: z.string().trim().min(1, "件名を入力してください").max(200, "200文字以内で入力してください").refine((s) => !s.includes("{{"), "「{{」は使えません"),
  body: z.string().trim().min(1, "本文を入力してください").max(50_000, "50,000文字以内で入力してください"),
});
export const typedDraft = (body: FormData): Draft => ({ subject: String(body.get("subject") ?? ""), body: String(body.get("body") ?? "") });
