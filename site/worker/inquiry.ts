export type Inquiry = { name: string; email: string; message: string };

export type InquiryResult = { ok: true; bot: boolean; inquiry: Inquiry } | { ok: false; error: string };

// The limits are also in contact/index.html, where the browser checks them first.
const MAX = { name: 80, email: 200, message: 5000 };

// No spaces or line breaks: the address becomes the Reply-To header.
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

export function readInquiry(form: FormData): InquiryResult {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const inquiry = { name: text("name"), email: text("email"), message: text("message").replaceAll("\r\n", "\n") };
  if (!inquiry.name || inquiry.name.length > MAX.name) return { ok: false, error: `お名前を ${MAX.name} 文字以内で入力してください。` };
  if (!EMAIL.test(inquiry.email) || inquiry.email.length > MAX.email) return { ok: false, error: "メールアドレスの形を確認してください。" };
  if (!inquiry.message || inquiry.message.length > MAX.message) return { ok: false, error: `お問い合わせ内容を ${MAX.message} 文字以内で入力してください。` };
  // People do not see the "website" field, so only a bot fills it in.
  return { ok: true, bot: text("website") !== "", inquiry };
}
