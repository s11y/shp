import { z } from "zod";

export const text = (max: number) => z.string().trim().max(max, `${max}文字以内で入力してください`);
export const required = (label: string, max: number) => text(max).min(1, `${label}を入力してください`);
/** A JSON value carried in a hidden field. */
export const json = <T extends z.ZodType>(schema: T) =>
  z.string().transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "送信内容を読み取れませんでした" });
      return z.NEVER;
    }
  }).pipe(schema);

/** What is wrong, by the name of the field. */
export type FieldErrors = Record<string, string[] | undefined>;
export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string; errors: FieldErrors };

export function parseForm<T extends z.ZodType>(schema: T, form: FormData): Parsed<z.infer<T>> {
  const result = schema.safeParse(Object.fromEntries(form));
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, error: result.error.issues[0]!.message, errors: z.flattenError(result.error).fieldErrors };
}

export function notFound(): never {
  throw new Response("Not Found", { status: 404 });
}
