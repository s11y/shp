import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CampaignEmail, INK, LINK, SOFT } from "./campaign-email";
import type { Email } from "./resend";
import type { Draft, Sender } from "./store";

// Resend fills in {{{…}}} in a broadcast. Braces that someone typed are written so that it sees none.
const page = (content: ReactNode) =>
  `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:24px 16px">${renderToStaticMarkup(content)
    .replaceAll("{", "&#123;")
    .replaceAll("}", "&#125;")}</body></html>`;

const from = ({ senderName, fromEmail }: Sender) => `"${senderName}" <${fromEmail}>`;
const UNSUBSCRIBE = "https://unsubscribe.invalid/";

export const renderCampaign = (sender: Sender, { subject, body }: Draft, unsubscribe = "{{{RESEND_UNSUBSCRIBE_URL}}}"): Email => ({
  from: from(sender),
  replyTo: sender.replyTo,
  subject,
  // Put in last, so that its braces stay. The link in the end part is the last one.
  html: withLast(page(<CampaignEmail body={body} sender={sender} unsubscribe={UNSUBSCRIBE} />), `href="${UNSUBSCRIBE}"`, `href="${unsubscribe}"`),
});

function withLast(text: string, find: string, put: string) {
  const at = text.lastIndexOf(find);
  return text.slice(0, at) + put + text.slice(at + find.length);
}

export const renderConfirmation = (sender: Sender, url: string): Email => ({
  from: from(sender),
  replyTo: sender.replyTo,
  subject: `${sender.senderName}のメール配信の登録確認`,
  html: page(
    <div style={{ maxWidth: 600, margin: "0 auto", color: INK, fontSize: 16, lineHeight: 1.8 }}>
      <p>{sender.senderName}のメール配信への登録を受け付けました。次のリンクを開いて、登録を完了してください。</p>
      <p><a href={url} style={{ color: LINK, overflowWrap: "anywhere" }}>{url}</a></p>
      <p style={{ color: SOFT, fontSize: 13 }}>リンクは7日間使えます。心当たりがないときは、このメールを無視してください。登録はされません。</p>
      <p style={{ color: SOFT, fontSize: 13 }}>{sender.senderName}<br />{sender.postalAddress}</p>
    </div>,
  ),
});
