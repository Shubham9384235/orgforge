/**
 * Tiny CSV writer.
 *
 * Two safety details:
 *  1. Quoting: a value containing a comma, quote or newline is wrapped in
 *     quotes and inner quotes are doubled, otherwise the columns would break.
 *  2. CSV injection: if a cell starts with = + - or @, Excel/Sheets treat it as
 *     a FORMULA when the file is opened (e.g. a note "=HYPERLINK(...)" could
 *     exfiltrate data). We prefix such cells with an apostrophe so they stay text.
 */
export function csvCell(value: string): string {
  let v = value;
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  if (/[",\n\r]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
