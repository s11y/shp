import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_FAQ_ITEMS } from "../src/domain/section";
import { THEME_KEYS } from "../src/domain/theme";
import { base, get, identityHeaders, resetDb } from "./helpers";
import { THEME_CLASSES } from "./theme-classes";

type Item = { id: string; question: string; answer: string };

let auth: Record<string, string> = {};

const item = (id: string, change: Partial<Item> = {}): Item => ({ id, question: `質問${id}`, answer: `答え${id}`, ...change });

function save(items: Item[], fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ displayName: "Hana", bio: "", blocks: [{ kind: "faq", id: "f", items }], sns: [], removeAvatar: false }));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return exports.default.fetch(`${base}/admin?index`, { method: "POST", redirect: "manual", headers: auth, body: form });
}

const storedSections = async () => JSON.parse((await env.DB.prepare("SELECT sections FROM pages WHERE slug = ''").first<{ sections: string }>())!.sections);
const publicPage = async () => (await get("/")).text();
const questions = (html: string) => [...html.matchAll(/<summary>(.*?)<\/summary>/g)].map(([, question]) => question);

beforeEach(async () => {
  await resetDb();
  auth = await identityHeaders("owner");
  await get("/admin", auth);
});

describe("よくある質問の保存", () => {
  it("並べた順に公開ページへ閉じた状態で出る", async () => {
    await save([item("b"), item("a")]);
    const html = await publicPage();
    expect(questions(html)).toEqual(["質問b", "質問a"]);
    expect(html).toContain("<p>答えb</p>");
    expect(html).not.toContain("<details open");
  });

  it("答えの改行を残し、タグは文字として出す", async () => {
    await save([item("a", { question: " <b>送料</b>は？ ", answer: "1 行目\n<script>alert(1)</script>\n" })]);
    const html = await publicPage();
    expect(questions(html)).toEqual(["&lt;b&gt;送料&lt;/b&gt;は？"]);
    expect(html).toContain("<p>1 行目\n&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  });

  it.each([
    ["空の質問", [item("a"), item("b", { question: "  " })], "items.1.question", "質問を入力してください"],
    ["空の答え", [item("a", { answer: "\n" })], "items.0.answer", "答えを入力してください"],
    ["質問が 0 問", [], "items", "質問を追加してください"],
    ["上限より多い質問", Array.from({ length: MAX_FAQ_ITEMS + 1 }, (_, i) => item(`${i}`)), "items", `質問は ${MAX_FAQ_ITEMS} 問までです`],
  ])("%sは保存せず、その欄にエラーを出す", async (_name, items, field, message) => {
    const html = await (await save(items)).text();
    expect(html).toMatch(field === "items" ? new RegExp(`ui-error-text">${message}`) : new RegExp(`id="blocks\\.0\\.${field}-error"[^>]*>${message}`));
    expect(await storedSections()).toEqual([]);
  });

  it("上限ちょうどの質問は保存できる", async () => {
    await save(Array.from({ length: MAX_FAQ_ITEMS }, (_, i) => item(`${i}`)));
    expect(questions(await publicPage())).toHaveLength(MAX_FAQ_ITEMS);
  });

  it.each(THEME_KEYS)("%s のテーマで出る", async (themeKey) => {
    await save([item("a")], { themeKey });
    expect(await publicPage()).toContain(`class="sk-faq ${THEME_CLASSES[themeKey]}-faq"`);
  });
});
