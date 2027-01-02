import { z } from "zod";

// Paths stagekit answers itself or may one day, and names a visitor could take for the operator's.
// A public page lives at `/<handle>`, so adding a word here takes down the page of whoever already has it.
const RESERVED: ReadonlySet<string> = new Set(
  `about abuse account accounts admin administrator api app apps assets auth billing blog callback contact dashboard docs
  edit embed explore favicon feed feeds gateway healthz help home index info legal login logout mail manifest me media
  moderator new news null oauth official open owner page pages password plans pricing privacy profile public register
  reset robots root search security settings shortkit shp signin signout signup sitemap slotkit sso staff stagekit static
  stats status support system team terms theme tracking undefined user users verify webhook webhooks www`.split(/\s+/),
);

// The name of a studio's page in its URL.
export const Handle = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{2,29}$/, "英小文字、数字、-、_ の 3〜30 文字で入力してください。先頭は英小文字か数字です")
  .refine((handle) => !RESERVED.has(handle), "この名前は使えません")
  .brand<"Handle">();
export type Handle = z.infer<typeof Handle>;

// Which public page: a studio's own at `/<handle>`, or null for the one at `/`.
export type PageAddress = Handle | null;

// What the shared studio has in place of a name. Never a Handle, so it takes no name from anyone, and there is one at most.
export const SHARED_HANDLE = "/";

export const pagePath = (address: PageAddress) => `/${address ?? ""}`;
