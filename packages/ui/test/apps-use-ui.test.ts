// The admin screens look alike because they are made of the same parts. This fails when one makes its own.
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const files = globSync(["apps/*/{app,src}/**/*.{ts,tsx,css}"], { cwd: root }).filter(
  // What stagekit's visitors see has the look of the theme they are given.
  (file) => !/^apps\/stagekit\/app\/(themes|storefront)\/|^apps\/stagekit\/app\/routes\/(?!admin)/.test(file),
);

type Rule = { name: string; files: RegExp; pattern: RegExp; fix: string };

const RULES: Rule[] = [
  { name: "button", files: /\.tsx$/, pattern: /<button\b/, fix: 'Use <Button> or <IconButton> from @shp/ui. variant="bare" has no look of its own.' },
  { name: "select", files: /\.tsx$/, pattern: /<select\b/, fix: "Use <SelectField>, or <Select> without a label, from @shp/ui." },
  { name: "textarea", files: /\.tsx$/, pattern: /<textarea\b/, fix: "Use <TextArea> from @shp/ui." },
  {
    name: "input",
    files: /\.tsx$/,
    // In JSX the type may stand on a later line of the tag.
    pattern: /<input\b(?!(?:(?!\/>)[\s\S])*?\btype="(?:hidden|radio|range|file)")/,
    fix: "Use <TextField>, <CheckField>, or <Input> without a label, from @shp/ui.",
  },
  {
    name: "date input",
    files: /\.tsx$/,
    pattern: /\btype=\{?["'`](?:date|time|datetime-local|month)["'`]/,
    fix: "The browser draws its popup its own way. Use <DateTimeField> or <MonthGrid> from @shp/ui/date-time.",
  },
  { name: "color input", files: /\.tsx$/, pattern: /\btype=\{?["'`]color["'`]/, fix: "The browser draws its popup its own way. Use <ColorField> from @shp/ui/color-field." },
  { name: "browser dialog", files: /\.tsx?$/, pattern: /(?<![.\w])(?:window\.)?(?:confirm|alert|prompt)\(/, fix: "Use <ConfirmDialog> or <AlertDialog> from @shp/ui/confirm, or useFlash from @shp/ui/flash." },
  { name: "font", files: /\.(tsx|css)$/, pattern: /font-family|fontFamily|\bfont-mono\b|monospace|fonts\.googleapis/, fix: "The font is set by @shp/ui. Leave it alone." },
  {
    name: "color",
    files: /\.(tsx|css)$/,
    pattern: /#(?:111111|111|333333|333|555555|555|666666|666|b3b3b3|d4d4d4|e5e5e5|eeeeee|eee|f5f5f5|fafafa|b42a16|c2341f|f0c4bd|fdf1ee|fdf1ef|8a5300)\b|-(?:gray|red|zinc|neutral)-\d{2,3}\b/i,
    fix: "Use the token: var(--ui-…) in CSS, or bg-ink, text-soft and the like in stagekit. See packages/ui/src/ui.css.",
  },
];

const findings = (rule: Rule, text: string, file: string) =>
  [...text.matchAll(new RegExp(rule.pattern, `${rule.pattern.flags}g`))].map((match) => `${file}:${text.slice(0, match.index).split("\n").length} ${match[0].trim()} — ${rule.fix}`);

const rule = (name: string) => RULES.find((r) => r.name === name)!;

describe("the apps use @shp/ui", () => {
  it("looks at every app", () => {
    expect(new Set(files.map((file) => file.split(path.sep)[1]))).toEqual(new Set(["gateway", "mailkit", "shortkit", "slotkit", "stagekit"]));
  });

  it.each(RULES)("$name", (r) => {
    expect(files.filter((file) => r.files.test(file)).flatMap((file) => findings(r, readFileSync(path.join(root, file), "utf8"), file))).toEqual([]);
  });

  // Each one is a mistake that was made before the package existed.
  it.each([
    ["select", '<select name="role">'],
    ["button", '<button type="submit" class="btn sub">編集</button>'],
    ["font", "code{font-family:ui-monospace,monospace}"],
    ["color", ".btn:hover{background:#333}"],
    ["input", '<input\n  name="email"\n  type="email"\n/><input type="hidden" />'],
    ["date input", '<TextField name="from" type="datetime-local" />'],
    ["browser dialog", '<Form onSubmit={(e) => { if (!confirm("削除しますか？")) e.preventDefault(); }}>'],
    ["color input", '<Input type="color" />'],
  ])("catches a %s", (name, text) => {
    expect(findings(rule(name), text, "x.tsx")).not.toEqual([]);
  });

  it("allows inputs that are not text boxes", () => {
    expect(findings(rule("input"), '<input\n  key="a"\n  type="radio"\n/>', "x.tsx")).toEqual([]);
  });
});
