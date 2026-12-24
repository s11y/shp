// Browsers send Origin on form posts. If it is present it must be this host.
export const sameOrigin = (origin: string | undefined, expected: string) => origin === undefined || origin === expected;

export const field = (form: FormData, key: string) => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
