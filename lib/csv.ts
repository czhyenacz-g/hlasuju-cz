// CSV pro český Excel: středník, BOM (diakritika), CRLF.

export type CsvCell = string | number;

export function csvCell(value: CsvCell): string {
  const text = String(value);
  // CSV injection: buňku, kterou by tabulkový procesor bral jako vzorec
  // (=, +, -, @, i za úvodními mezerami, tabulátorem či koncem řádku),
  // uvodit apostrofem. Čísla z naší aplikace projdou beze změny.
  const safe = typeof value === "string" && /^\s*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: CsvCell[][]): string {
  return "﻿" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
