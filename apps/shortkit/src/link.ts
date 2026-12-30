import { z } from "zod";

// The paths the app uses itself. A slug has no dot or underscore, so it cannot take any other.
const RESERVED = new Set(["admin", "assets"]);

export const Slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/, "半角の英数字とハイフンで40文字までにしてください。最初と最後にハイフンは使えません")
  .refine((slug) => !RESERVED.has(slug), "その文字は使えません")
  .brand<"Slug">();
export type Slug = z.infer<typeof Slug>;

/** What the owner calls a link. Empty when it has no title. */
export const Title = z.string().trim().max(80, "80文字以内で入力してください").default("");

// Without 0, o, 1, i and l, which look alike.
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
// Bytes from here up would make the first letters more likely than the others.
const FAIR = 256 - (256 % ALPHABET.length);

export function randomSlug(): Slug {
  let text = "";
  while (text.length < 6) {
    for (const byte of crypto.getRandomValues(new Uint8Array(6 - text.length))) if (byte < FAIR) text += ALPHABET[byte % ALPHABET.length];
  }
  const slug = Slug.safeParse(text);
  return slug.success ? slug.data : randomSlug();
}

/** The URL a short link goes to, from what was typed. `ownHostnames` answer short links: going there could loop. */
export const destination = (ownHostnames: string[]) =>
  z
    .string()
    .trim()
    .min(1, "リンク元の URL を入力してください")
    .transform((typed, ctx) => {
      const refuse = (message: string) => {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      };
      // A colon before a digit is a port ("example.com:8080"), not a scheme.
      const url = URL.parse(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed) ? typed : `https://${typed}`);
      if (!url) return refuse("URL の形が正しくありません");
      if (url.protocol !== "https:" && url.protocol !== "http:") return refuse("http か https の URL を入力してください");
      if (url.username || url.password) return refuse("ユーザー名やパスワードが入った URL は使えません");
      if (ownHostnames.includes(url.hostname.replace(/\.$/, ""))) return refuse("短縮URL自身のドメインは指定できません");
      if (url.href.length > 2048) return refuse("URL が長すぎます");
      return url.href;
    });
