// Datum ukončení veřejné ankety. Uživatel volí den (YYYY-MM-DD), anketa
// přijímá hlasy do konce toho dne v českém čase. Čistý modul bez DB —
// používá ho validace na serveru, editor i widget (zobrazení data).

export const POLL_TIME_ZONE = "Europe/Prague";
/** Nejzazší datum ukončení: rok od dneška. */
export const MAX_CLOSING_DAYS = 365;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dnešní datum (YYYY-MM-DD) v českém čase. */
export function todayInPrague(now: Date = new Date()): string {
  return dateInPrague(now);
}

function dateInPrague(instant: Date): string {
  // en-CA formátuje jako YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: POLL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** Posun Europe/Prague vůči UTC v minutách v daném okamžiku (+60 / +120). */
function pragueOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: POLL_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** Přičte dny ke kalendářnímu datu YYYY-MM-DD. */
export function addDays(date: string, days: number): string {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error("Neplatné datum.");
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return utc.toISOString().slice(0, 10);
}

/**
 * Okamžik konce dne `date` v Praze (tj. začátek následujícího dne) —
 * hlasy se přijímají, dokud `now < closesAt`.
 */
export function endOfDayInPrague(date: string): Date {
  const next = addDays(date, 1);
  const [year, month, day] = next.split("-").map(Number);
  const midnightAsUtc = Date.UTC(year, month - 1, day);
  // Offset v okamžiku půlnoci (přechody letního času jsou v noci na
  // neděli ve 2–3 h, půlnoci se netýkají).
  const offset = pragueOffsetMinutes(new Date(midnightAsUtc - 12 * 60 * 60 * 1000));
  return new Date(midnightAsUtc - offset * 60 * 1000);
}

export type ClosingDateResult = { ok: true; value: Date | null } | { ok: false; error: string };

/** Validace volitelného data ukončení z formuláře. Prázdné = bez data. */
export function parseClosingDate(raw: unknown, now: Date = new Date()): ClosingDateResult {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "Datum ukončení musí být text ve tvaru RRRR-MM-DD." };
  const match = DATE_PATTERN.exec(raw);
  if (!match) return { ok: false, error: "Datum ukončení musí být ve tvaru RRRR-MM-DD." };
  // Kontrola skutečného dne (31. 2. apod.).
  if (addDays(raw, 0) !== raw) return { ok: false, error: "Neplatné datum ukončení." };
  const today = todayInPrague(now);
  if (raw < today) return { ok: false, error: "Datum ukončení nesmí být v minulosti." };
  if (raw > addDays(today, MAX_CLOSING_DAYS)) return { ok: false, error: `Datum ukončení může být nejvýš ${MAX_CLOSING_DAYS} dní dopředu.` };
  return { ok: true, value: endOfDayInPrague(raw) };
}

/** Poslední den hlasování ve tvaru „30. 11. 2026“ (closesAt = začátek dalšího dne). */
export function formatClosingDay(closesAt: Date | string): string {
  const instant = new Date(new Date(closesAt).getTime() - 1000);
  return new Intl.DateTimeFormat("cs-CZ", { timeZone: POLL_TIME_ZONE, day: "numeric", month: "numeric", year: "numeric" }).format(instant);
}
