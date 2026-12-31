// A spreadsheet runs a cell that starts with one of these as a formula. A quote mark in front makes it text.
const inert = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const cell = (value: string | number) => {
  const text = typeof value === "number" ? String(value) : inert(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

// Starts with a byte order mark: without it, Excel reads Japanese text in the wrong encoding.
export const toCsv = (rows: (string | number)[][]) => `\uFEFF${rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("")}`;
