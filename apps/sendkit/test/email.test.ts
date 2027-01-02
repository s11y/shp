import { describe, expect, it } from "vitest";
import { addressesIn } from "../src/address";
import { renderCampaign } from "../src/email";

const sender = { senderName: "山田商店", fromEmail: "news@example.com", replyTo: "", postalAddress: "東京都千代田区1-1", intro: "" };
const html = (body: string) => renderCampaign(sender, { subject: "件名", body }).html;

describe("the email of a campaign", () => {
  it("turns the marks into headings, lists, bold text and links", () => {
    const mail = html("# 見出し\n一行目\n二行目\n\n- りんご\n- **みかん**\n\n[お店](https://shop.example/a?b=1&c=2) と https://example.com/x。");
    expect(mail).toMatch(/<h2[^>]*>見出し<\/h2>/);
    expect(mail).toContain("一行目<br/>二行目");
    expect(mail).toMatch(/<li>りんご<\/li><li><strong>みかん<\/strong><\/li>/);
    expect(mail).toMatch(/<a href="https:\/\/shop\.example\/a\?b=1&amp;c=2"[^>]*>お店<\/a>/);
    expect(mail).toMatch(/<a href="https:\/\/example\.com\/x"[^>]*>https:\/\/example\.com\/x<\/a>。/);
  });

  it("shows HTML and script links as plain text", () => {
    const mail = html("<img src=x onerror=alert(1)> [x](javascript:alert(1))");
    expect(mail).not.toContain("<img");
    expect(mail).not.toContain('href="javascript');
  });

  it("names the sender and links to Resend's way out, once, whatever is typed", () => {
    const mail = html("{{{RESEND_UNSUBSCRIBE_URL}}} {{{contact.email}}} https://unsubscribe.invalid/");
    expect(mail.match(/\{\{\{/g)).toHaveLength(1);
    expect(mail).toMatch(/<a href="\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}"[^>]*>配信を解除する<\/a>/);
    expect(mail).toContain("山田商店");
    expect(mail).toContain("東京都千代田区1-1");
  });
});

describe("the addresses in a CSV", () => {
  it("finds one on each line, in any column, without repeats", () => {
    const csv = '\uFEFF名前,メール\r\n田中,Tanaka@Example.com\r\n"suzuki@example.com",鈴木\r\n佐藤,tanaka@example.com\r\n\r\n=cmd@example.com\r\n';
    expect(addressesIn(csv)).toEqual({ emails: ["tanaka@example.com", "suzuki@example.com"], skipped: 2 });
  });
});
