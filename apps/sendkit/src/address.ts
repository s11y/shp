import { z } from "zod";

/** An email address as it is stored. The first character keeps a spreadsheet from reading an exported one as a formula. */
export const EmailAddress = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "メールアドレスが長すぎます")
  .pipe(z.email("メールアドレスの形が正しくありません"))
  .refine((email) => /^[a-z0-9_]/.test(email), "メールアドレスの形が正しくありません");

/** The first address on each line of a CSV, without repeats. `skipped` counts the lines that have none, such as a header. */
export function addressesIn(csv: string): { emails: string[]; skipped: number } {
  const lines = csv.split(/\r\n|\r|\n/).filter((line) => line.trim());
  const found = lines.flatMap((line) => {
    for (const cell of line.split(/[,;\t]/)) {
      const email = EmailAddress.safeParse(cell.trim().replace(/^"(.*)"$/, "$1"));
      if (email.success) return [email.data];
    }
    return [];
  });
  return { emails: [...new Set(found)], skipped: lines.length - found.length };
}
