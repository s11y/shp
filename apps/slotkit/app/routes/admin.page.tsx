import { Breadcrumb, Button, Card, CheckField, ErrorNote, ICONS, IconButton, PageHead, SelectField, TextArea, TextField } from "@shp/ui";
import { ConfirmDialog } from "@shp/ui/confirm";
import { DateRangeField, type DateRange } from "@shp/ui/date-time";
import { useUnsaved } from "@shp/ui/unsaved";
import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { json, notFound, parseForm, required, text, type FieldErrors } from "../../src/form";
import { requireHost } from "../../src/host";
import { DEFAULT_RULES, openSlots, Rules, slotsAsText } from "../../src/slots";
import { DAY, isoDate } from "../../src/time";
import { deletePage, loadBusy, pageById, savePage, type BookingPageInput } from "../../src/store";
import { HoursEditor } from "../hours-editor";
import { ShareCard } from "../ui";
import type { Route } from "./+types/admin.page";

const NEW: BookingPageInput = { slug: "", title: "", description: "", location: "", rules: DEFAULT_RULES, isOpen: true };

export async function loader({ request, params, context: { env } }: Route.LoaderArgs) {
  const host = await requireHost(request, env);
  const now = Date.now();
  const today = isoDate(now);
  if (params.id === "new") return { page: NEW, share: null, today };
  const page = (await pageById(env.DB, host.id, params.id)) ?? notFound();
  const slots = openSlots(page.rules, await loadBusy(env, host.id, now), now);
  // A page may offer half a year, which is too long for a message.
  const pasted = slots.filter((slot) => slot < slots[0]! + 21 * DAY);
  const share = {
    url: new URL(`/b/${page.slug}`, request.url).href,
    text: slotsAsText(pasted, page.rules.durationMin),
    textTitle: pasted.length < slots.length ? "空き時間の文章（3週間分）" : "空き時間の文章",
  };
  return { page, share, today };
}

const day = z.literal("").transform(() => null).or(z.iso.date());

const Submission = z.object({
  title: required("タイトル", 80),
  slug: z.string().trim().regex(/^([a-z0-9][a-z0-9-]{1,38}[a-z0-9])?$/, "リンクの文字は、半角の英小文字・数字・ハイフンで3〜40文字にしてください"),
  description: text(1000),
  location: text(300),
  hours: json(Rules.shape.hours),
  durationMin: z.coerce.number().pipe(Rules.shape.durationMin),
  bufferMin: z.coerce.number().pipe(Rules.shape.bufferMin),
  noticeHours: z.coerce.number().pipe(Rules.shape.noticeHours),
  firstDay: day,
  lastDay: day,
  skipAllDay: z.enum(["on", "off"]).transform((v) => v === "on"),
  isOpen: z.literal("on").optional(),
}).refine((p) => !p.firstDay || !p.lastDay || p.firstDay <= p.lastDay, { path: ["lastDay"], error: "受付期間の終了日は、開始日以降にしてください" });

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
  if (!form.ok) return data({ errors: form.errors }, 400);
  const { title, description, location, isOpen, slug, ...rules } = form.data;
  const id = isNew ? crypto.randomUUID() : params.id;
  const stored = await savePage(env.DB, host.id, id, { title, description, location, rules, slug: slug || crypto.randomUUID().slice(0, 8), isOpen: isOpen === "on" });
  if (!stored) return data({ errors: { slug: ["そのリンクはもう使われています。別の文字にしてください。"] } as FieldErrors }, 409);
  return redirect("/admin?saved");
}

const options = (values: readonly (readonly [number, string])[]) => values.map(([value, label]) => <option key={value} value={value}>{label}</option>);

export default function EditPage({ loaderData: { page, share, today }, actionData, params }: Route.ComponentProps) {
  const sending = useNavigation().state !== "idle";
  const isNew = params.id === "new";
  const title = isNew ? "予約ページ作成" : page.title;
  const [period, setPeriod] = useState<DateRange>({ start: page.rules.firstDay ?? undefined, end: page.rules.lastDay ?? undefined });
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const unsaved = useUnsaved(form);
  useEffect(() => {
    if (actionData) form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [actionData]);
  // The other rules are picked from lists, so their errors have no field to stand under.
  const { title: titleErrors, slug: slugErrors, location: locationErrors, description: descriptionErrors, firstDay: firstDayErrors, lastDay: lastDayErrors, ...others } = actionData?.errors ?? {};
  return (
    <>
      <Breadcrumb current={title}><Link to="/admin">予定</Link></Breadcrumb>
      <Form method="post" className="stack" key={params.id} ref={setForm} noValidate>
        <PageHead title={title}>
          <div className="actions">
            {!isNew && (
              <ConfirmDialog
                title="この予約ページを削除しますか？"
                trigger={(open) => <IconButton variant="danger" icon={ICONS.trash} label="予約ページを削除" onClick={open} />}
                action={<Button type="submit" form="delete" variant="destroy" name="intent" value="delete" disabled={sending}>削除する</Button>}
              >
                決まった予定は残ります。
              </ConfirmDialog>
            )}
            <Button type="submit" variant="primary" disabled={sending || (!isNew && !unsaved)}>{sending ? "保存しています…" : isNew ? "作成する" : "保存する"}</Button>
          </div>
        </PageHead>
        <ErrorNote>{Object.values(others)[0]?.[0]}</ErrorNote>
        {share && <ShareCard {...share} />}
        <div className="ui-card">
          <TextField name="title" label="タイトル" required maxLength={80} defaultValue={page.title} placeholder="30分オンライン相談" errors={titleErrors} />
          <TextField name="location" label="場所・会議の URL（任意）" maxLength={300} defaultValue={page.location} placeholder="https://meet.google.com/…" errors={locationErrors} />
          <TextArea name="description" label="説明（任意）" rows={3} maxLength={1000} defaultValue={page.description} errors={descriptionErrors} />
          <TextField name="slug" label="リンク" prefix="/b/" maxLength={40} defaultValue={page.slug} placeholder="自動で決まります" autoCapitalize="none" errors={slugErrors} />
        </div>
        <Card title="1回の予約">
          <div className="settings">
            <SelectField name="durationMin" label="長さ" defaultValue={page.rules.durationMin}>{options([[15, "15分"], [30, "30分"], [45, "45分"], [60, "60分"], [90, "90分"], [120, "120分"]])}</SelectField>
            <SelectField name="bufferMin" label="前後に空ける時間" defaultValue={page.rules.bufferMin}>{options([[0, "なし"], [10, "10分"], [15, "15分"], [30, "30分"], [60, "60分"]])}</SelectField>
          </div>
        </Card>
        <Card title="受付時間" action={<CheckField label="予約を受け付ける" name="isOpen" defaultChecked={page.isOpen} />}>
          <HoursEditor initial={page.rules.hours} />
        </Card>
        <Card title="受付設定">
          <div className="settings">
            <DateRangeField names={{ start: "firstDay", end: "lastDay" }} label="受付期間" value={period} onChange={setPeriod} now={today} min={today} errors={firstDayErrors ?? lastDayErrors} />
            <SelectField name="noticeHours" label="申し込みの締め切り" defaultValue={page.rules.noticeHours}>{options([[0, "直前まで"], [1, "1時間前"], [4, "4時間前"], [24, "1日前"], [48, "2日前"], [72, "3日前"], [168, "1週間前"]])}</SelectField>
            <SelectField name="skipAllDay" label="終日の予定がある日" defaultValue={page.rules.skipAllDay ? "on" : "off"}>
              <option value="off">受け付けない</option>
              <option value="on">受け付ける</option>
            </SelectField>
          </div>
        </Card>
      </Form>
      {!isNew && <Form method="post" id="delete" />}
    </>
  );
}
