import { buttonClass, Card, Icon, ICONS, Row, RowMain, Rows } from "@shp/ui";
import { CopyIconButton } from "@shp/ui/copy";
import { googleCalendarUrl, type CalendarEvent } from "../src/calendar-event";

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
