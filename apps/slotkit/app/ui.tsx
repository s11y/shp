import { Button, buttonClass, Card, Icon, ICONS, IconButton, Row, RowMain, Rows } from "@shp/ui";
import { useState } from "react";
import { googleCalendarUrl, type CalendarEvent } from "../src/calendar-event";

type CopySource = { text: string } | { path: string };

/** Copies `text`, or the full URL of `path`. */
function useCopy(source: CopySource) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText("text" in source ? source.text : new URL(source.path, location.href).href);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return { state, copy, result: { idle: null, done: "コピーしました", failed: "コピーできませんでした" }[state] };
}

export function CopyButton({ label, ...source }: { label: string } & CopySource) {
  const { copy, result } = useCopy(source);
  return (
    <Button onClick={copy}>
      <span aria-live="polite">{result ?? label}</span>
    </Button>
  );
}

/** For a list, where `label` also names the row. */
export function CopyIconButton({ label, title, ...source }: { label: string; title: string } & CopySource) {
  const { state, copy, result } = useCopy(source);
  return (
    <>
      <IconButton icon={{ idle: ICONS.copy, done: ICONS.check, failed: ICONS.alert }[state]} label={label} title={result ?? title} onClick={copy} />
      <span role="status" className="ui-sr-only">{result}</span>
    </>
  );
}

/** What a host sends to a guest: the link, and the same times as `text` to paste into a message. */
export function ShareCard({ url, textTitle, text }: { url: string; textTitle: string; text: string }) {
  return (
    <Card title="相手に送る">
      <Rows>
        <Row>
          <RowMain title="リンク" sub={url} />
          <a className={buttonClass("secondary", true)} href={url} target="_blank" rel="noreferrer" aria-label="相手の画面を見る" title="相手の画面を見る"><Icon d={ICONS.open} /></a>
          <CopyIconButton label="リンクをコピー" title="リンクをコピー" text={url} />
        </Row>
        {text && (
          <Row>
            <RowMain title={textTitle} sub={text} truncate />
            <CopyIconButton label={`${textTitle}をコピー`} title={`${textTitle}をコピー`} text={text} />
          </Row>
        )}
      </Rows>
    </Card>
  );
}

export function Place({ value }: { value: string }) {
  return /^https:\/\//.test(value) ? <a href={value} rel="noreferrer">{value}</a> : <>{value}</>;
}

export function AddToCalendar({ event, icsPath }: { event: Omit<CalendarEvent, "id">; icsPath: string }) {
  return (
    <div className="actions">
      <a className={buttonClass("primary")} href={googleCalendarUrl(event)} target="_blank" rel="noreferrer">Google カレンダーに追加</a>
      <a className={buttonClass()} href={icsPath} download="slotkit.ics">ほかのカレンダー（.ics）</a>
    </div>
  );
}
