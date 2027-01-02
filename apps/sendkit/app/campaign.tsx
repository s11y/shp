import { Badge, Card, TextArea, TextField } from "@shp/ui";
import type { FieldErrors } from "../src/form";
import { CampaignEmail } from "../src/campaign-email";
import type { Campaign, Draft, Sender } from "../src/store";

const STATUS: Record<Campaign["status"], string> = { draft: "下書き", sending: "送信待ち", sent: "送信済み" };
export const StatusBadge = ({ status }: Pick<Campaign, "status">) => <Badge tone={status === "sent" ? "dark" : undefined}>{STATUS[status]}</Badge>;

export const DraftFields = ({ values, errors, onBody }: { values?: Draft; errors?: FieldErrors; onBody?: (body: string) => void }) => (
  <>
    <TextField name="subject" label="件名" maxLength={200} defaultValue={values?.subject} errors={errors?.subject} />
    <TextArea
      name="body"
      label="本文"
      rows={14}
      info="行の初めの「# 」は見出し、「- 」は箇条書きになります。**文字** は太字、[文字](https://…) はリンクです。URL はそのまま書いてもリンクになります。"
      defaultValue={values?.body}
      errors={errors?.body}
      onChange={(event) => onBody?.(event.target.value)}
    />
  </>
);

export const Preview = ({ body, sender }: { body: string; sender: Pick<Sender, "senderName" | "postalAddress"> }) => (
  <Card title="プレビュー" hint="最後の差出人、住所、解除のリンクは、どのメールにも付きます">
    <CampaignEmail body={body} sender={sender} unsubscribe="#" />
  </Card>
);

const WHEN = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const when = (time: number) => WHEN.format(time);
