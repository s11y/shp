// The body of a campaign, as subscribers see it and as the admin previews it.
// The styles are inline, with their own colours: mail apps know neither style sheets nor our tokens.
import { parseMarkup, type Inline } from "./markup";
import type { Sender } from "./store";

export const INK = "#1a1a1a";
export const SOFT = "#6b6b6b";
const LINE = "#dddddd";
export const LINK = "#0b57d0";

const inline = (parts: Inline[]) =>
  parts.map((part, i) => {
    switch (part.kind) {
      case "text": return part.text;
      case "bold": return <strong key={i}>{part.text}</strong>;
      case "link": return <a key={i} href={part.href} style={{ color: LINK, overflowWrap: "anywhere" }}>{part.text}</a>;
      case "break": return <br key={i} />;
    }
  });

/** `unsubscribe` is where the link at the end goes. */
export function CampaignEmail({ body, sender, unsubscribe }: { body: string; sender: Pick<Sender, "senderName" | "postalAddress">; unsubscribe: string }) {
  return (
    <div style={{ width: "100%", maxWidth: 600, margin: "0 auto", color: INK, fontSize: 16, lineHeight: 1.8 }}>
      {parseMarkup(body).map((block, i) => {
        switch (block.kind) {
          case "heading": return <h2 key={i} style={{ margin: "32px 0 12px", fontSize: 20, lineHeight: 1.5 }}>{inline(block.content)}</h2>;
          case "paragraph": return <p key={i} style={{ margin: "0 0 20px" }}>{inline(block.content)}</p>;
          case "list": return <ul key={i} style={{ margin: "0 0 20px", paddingLeft: 24, listStyle: "disc" }}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul>;
        }
      })}
      <div style={{ marginTop: 40, paddingTop: 16, borderTop: `1px solid ${LINE}`, color: SOFT, fontSize: 13 }}>
        <div>{sender.senderName}</div>
        <div>{sender.postalAddress}</div>
        <div style={{ marginTop: 8 }}><a href={unsubscribe} style={{ color: SOFT }}>配信を解除する</a></div>
      </div>
    </div>
  );
}
