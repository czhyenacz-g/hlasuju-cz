// „Moje ankety“ — Hlasuju.cz nemá uživatelské účty (správa je přes tajný
// odkaz /m/<token>, který chodí i e-mailem). Aby tvůrce své ankety
// našel, prohlížeč si pamatuje odkazy na správu anket, které v něm
// vznikly nebo byly otevřené. Jen localStorage tohoto zařízení, nikam
// se neposílá. Čistý modul (bez DOM), úložiště se předává — kvůli testům.

export type MyPoll = { publicCode: string; moderatorToken: string; question: string; createdAt: string };

export const MY_POLLS_KEY = "hlasuju:my-polls";
export const MAX_MY_POLLS = 50;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function isMyPoll(value: unknown): value is MyPoll {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.publicCode === "string" &&
    /^\d{6}$/.test(v.publicCode) &&
    typeof v.moderatorToken === "string" &&
    /^[A-Za-z0-9_-]{20,64}$/.test(v.moderatorToken) &&
    typeof v.question === "string" &&
    typeof v.createdAt === "string"
  );
}

export function readMyPolls(storage: StorageLike | null): MyPoll[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(MY_POLLS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isMyPoll) : [];
  } catch {
    return [];
  }
}

function write(storage: StorageLike, polls: MyPoll[]) {
  try {
    storage.setItem(MY_POLLS_KEY, JSON.stringify(polls.slice(0, MAX_MY_POLLS)));
  } catch {
    // Plné nebo zablokované úložiště — přehled je jen pohodlí navíc.
  }
}

/** Přidá anketu na začátek (nebo aktualizuje text otázky u existující). */
export function rememberMyPoll(storage: StorageLike | null, poll: MyPoll): void {
  if (!storage || !isMyPoll(poll)) return;
  const others = readMyPolls(storage).filter((item) => item.moderatorToken !== poll.moderatorToken);
  const existing = readMyPolls(storage).find((item) => item.moderatorToken === poll.moderatorToken);
  write(storage, [{ ...poll, question: poll.question.slice(0, 300), createdAt: existing?.createdAt ?? poll.createdAt }, ...others]);
}

export function forgetMyPoll(storage: StorageLike | null, moderatorToken: string): void {
  if (!storage) return;
  write(
    storage,
    readMyPolls(storage).filter((item) => item.moderatorToken !== moderatorToken)
  );
}

/** localStorage, nebo null (soukromé okno, zablokované cookies, SSR). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
