import { z } from "zod";

/** What is wrong, by the name of the field. */
export type FieldErrors = Record<string, string[]>;
export type Parsed<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

export function parseForm<T extends z.ZodType>(schema: T, form: FormData): Parsed<z.infer<T>> {
  const result = schema.safeParse(Object.fromEntries(form));
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, errors: z.flattenError(result.error).fieldErrors as FieldErrors };
}

export function notFound(): never {
  throw new Response("Not Found", { status: 404 });
}
