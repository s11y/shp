import { Button, Card, CheckField, ErrorNote, PageHead, SelectField, TextArea, TextField, buttonClass } from "@shp/ui";
import { saved, useFlash } from "@shp/ui/flash";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { json, notFound, parseForm, required, text } from "../../src/form";
import { requireHost } from "../../src/host";
import { DEFAULT_RULES, openSlots, Rules, slotsAsText } from "../../src/slots";
import { deletePage, loadBusy, pageById, savePage, type BookingPageInput } from "../../src/store";
import { HoursEditor } from "../hours-editor";
import { CopyButton } from "../ui";
import type { Route } from "./+types/admin.page";

const NEW: BookingPageInput = { slug: "", title: "", description: "", location: "", rules: DEFAULT_RULES, isOpen: true };

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  if (params.id === "new") return { page: NEW, freeText: null };
  const page = (await pageById(env.DB, host.id, params.id)) ?? notFound();
  const now = Date.now();
  const slots = openSlots(page.rules, await loadBusy(env, host.id, now), now);
  return { page, freeText: slotsAsText(slots, page.rules.durationMin) };
}

const Submission = z.object({
  title: required("タイトル", 80),
  slug: z.string().trim().regex(/^([a-z0-9][a-z0-9-]{1,38}[a-z0-9])?$/, "リンクの文字は、半角の英小文字・数字・ハイフンで3〜40文字にしてください"),
  description: text(1000),
  location: text(300),
  hours: json(Rules.shape.hours),
  durationMin: z.coerce.number().pipe(Rules.shape.durationMin),
  bufferMin: z.coerce.number().pipe(Rules.shape.bufferMin),
  noticeHours: z.coerce.number().pipe(Rules.shape.noticeHours),
  horizonDays: z.coerce.number().pipe(Rules.shape.horizonDays),
  // An unticked checkbox sends nothing.
  skipAllDay: z.literal("on").optional().transform(Boolean),
  isOpen: z.literal("on").optional(),
});

export async function action({ request, params, context: { env } }: Route.ActionArgs) {
  const host = await requireHost(request, env);
  const body = await request.formData();
  const isNew = params.id === "new";
  if (!isNew && !(await pageById(env.DB, host.id, params.id))) notFound();
  if (body.get("intent") === "delete") {
    await deletePage(env.DB, host.id, params.id);
    return redirect("/admin");
  }
  const form = parseForm(Submission, body);
  if (!form.ok) return data({ error: form.error, flash: undefined }, 400);
  const { title, description, location, isOpen, slug, ...rules } = form.data;
  const id = isNew ? crypto.randomUUID() : params.id;
  const stored = await savePage(env.DB, host.id, id, { title, description, location, rules, slug: slug || crypto.randomUUID().slice(0, 8), isOpen: isOpen === "on" });
  if (!stored) return data({ error: "そのリンクはもう使われています。別の文字にしてください。", flash: undefined }, 409);
  return isNew ? redirect(`/admin/pages/${id}`) : data({ error: null, flash: saved().flash });
}

const options = (values: readonly (readonly [number, string])[]) => values.map(([value, label]) => <option key={value} value={value}>{label}</option>);

export default function EditPage({ loaderData: { page, freeText }, actionData, params }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  const isNew = params.id === "new";
  useFlash(actionData?.flash);
  return (
    <>
      <Link to="/admin" className="back">← 予定に戻る</Link>
      <Form method="post" className="stack" key={params.id}>
        <PageHead title={isNew ? "予約ページを作る" : page.title}>
          <Button type="submit" variant="primary" disabled={sending}>{sending ? "保存しています…" : isNew ? "作成する" : "保存する"}</Button>
        </PageHead>
        <ErrorNote>{actionData?.error}</ErrorNote>
        {!isNew && (
          <Card title="相手に送る">
            <div className="actions">
              <CopyButton label="リンクをコピー" path={`/b/${page.slug}`} />
              {freeText && <CopyButton label="空き時間を文章でコピー" text={freeText} />}
              <a className={buttonClass()} href={`/b/${page.slug}`} target="_blank" rel="noreferrer">相手の画面を見る</a>
            </div>
          </Card>
        )}
        <Card title="基本情報">
          <TextField name="title" label="タイトル" hint="相手に見えます" required maxLength={80} defaultValue={page.title} placeholder="30分オンライン相談" />
          <TextField name="location" label="場所" hint="会議の URL か、住所や電話番号。会議の URL は、予定が決まるまで相手に見えません" maxLength={300} defaultValue={page.location} placeholder="https://meet.google.com/…" />
          <TextArea name="description" label="説明（任意）" rows={3} maxLength={1000} defaultValue={page.description} />
          <TextField name="slug" label="リンクの文字" hint="/b/ のあとに続く文字です。空なら自動で決めます" maxLength={40} defaultValue={page.slug} placeholder="soudan" autoCapitalize="none" />
          <CheckField label="予約を受け付ける" name="isOpen" defaultChecked={page.isOpen} />
        </Card>
        <Card title="受け付ける時間">
          <HoursEditor initial={page.rules.hours} />
          <div className="grid">
            <SelectField name="durationMin" label="1回の長さ" defaultValue={page.rules.durationMin}>{options([[15, "15分"], [30, "30分"], [45, "45分"], [60, "60分"], [90, "90分"], [120, "120分"]])}</SelectField>
            <SelectField name="bufferMin" label="前後に空ける時間" defaultValue={page.rules.bufferMin}>{options([[0, "なし"], [10, "10分"], [15, "15分"], [30, "30分"], [60, "60分"]])}</SelectField>
            <SelectField name="noticeHours" label="締め切り" defaultValue={page.rules.noticeHours}>{options([[0, "直前まで"], [1, "1時間前"], [4, "4時間前"], [24, "1日前"], [48, "2日前"], [72, "3日前"], [168, "1週間前"]])}</SelectField>
            <SelectField name="horizonDays" label="受け付ける範囲" defaultValue={page.rules.horizonDays}>{options([[7, "1週間先まで"], [14, "2週間先まで"], [21, "3週間先まで"], [30, "30日先まで"], [60, "60日先まで"]])}</SelectField>
          </div>
          <div>
            <CheckField label="終日の予定は無視する" name="skipAllDay" defaultChecked={page.rules.skipAllDay} />
            <p className="ui-hint">つないだカレンダーに終日の予定がある日も、このリンクの候補に出します。終日で入れた休みの日も出ます。Google でほかの人から共有されたカレンダーには効きません</p>
          </div>
        </Card>
      </Form>
      {!isNew && (
        <Form method="post" onSubmit={(e) => { if (!confirm("この予約ページを削除しますか？ 決まった予定は残ります。")) e.preventDefault(); }}>
          <Button type="submit" variant="danger" name="intent" value="delete">予約ページを削除する</Button>
        </Form>
      )}
    </>
  );
}
