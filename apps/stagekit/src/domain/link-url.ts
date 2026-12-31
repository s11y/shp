// Where a link can lead: a web page, a mail to an address, or a phone call. Any other scheme, such as
// javascript:, is refused, because these become hrefs.
const LINK_URL = /^(https?:\/\/|mailto:[^\s@]+@[^\s@]+$|tel:\+?[\d-]+$)/i;

export const isLinkUrl = (url: string) => LINK_URL.test(url);
export const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

// What was typed for a link, as its URL: a bare mail address or phone number gets its scheme.
export function toLinkUrl(typed: string): string {
  const text = typed.trim();
  // Japanese input leaves full-width digits and signs.
  const ascii = text.normalize("NFKC");
  if (/^[^\s@:/?]+@[^\s@:/?]+\.[^\s@:/?]+$/.test(ascii)) return `mailto:${ascii}`;
  if (/^\+?[\d\s()\-‐−ー]+$/.test(ascii)) {
    const number = ascii.replace(/[^\d+]/g, "");
    if (/^\+?\d{10,15}$/.test(number)) return `tel:${number}`;
  }
  return text;
}

// Appended as text: URLSearchParams would re-encode the query the owner typed.
export function appendQuery(url: string, query: string): string {
  const [beforeHash = "", ...hash] = url.split("#");
  const separator = !beforeHash.includes("?") ? "?" : /[?&]$/.test(beforeHash) ? "" : "&";
  return [`${beforeHash}${separator}${query}`, ...hash].join("#");
}
