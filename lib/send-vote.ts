import type { Answer } from "./polls/types.ts";

/** Déle na odpověď serveru nečekáme — zaseknuté spojení nesmí zamknout formulář. */
export const VOTE_TIMEOUT_MS = 15_000;

export type SendVoteResult =
  /** Server hlas potvrdil. `answer` = uložená odpověď; `earlier` = platí dřívější, jiná než teď odeslaná. */
  | { kind: "stored"; answer: Answer; earlier: boolean }
  /** Server hlas prokazatelně nepřijal. */
  | { kind: "rejected"; status: number; message: string | null }
  /** Výpadek spojení, vypršení času nebo chyba serveru: hlas mohl i nemusel dorazit. */
  | { kind: "unknown" };

export const UNKNOWN_VOTE_MESSAGE =
  "Spojení se přerušilo a nevíme, jestli odpověď dorazila. Odešlete ji prosím znovu – dvakrát se nezapočítá.";

/** Odešle hlas. Úspěch hlásí jen po potvrzení serveru, nikdy nevyhazuje výjimku. */
export async function sendVote(
  publicCode: string,
  vote: { questionId: number; answer: Answer; participantId: string },
  timeoutMs = VOTE_TIMEOUT_MS
): Promise<SendVoteResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`/api/polls/public/${publicCode}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(vote),
      signal: controller.signal,
    });
    if (response.status >= 500) return { kind: "unknown" };
    const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; answer?: Answer } | null;
    if (!response.ok) return { kind: "rejected", status: response.status, message: body?.error ?? null };
    // 200 bez našeho JSON (přihlašovací stránka cizí Wi-Fi) není potvrzení.
    if (body?.ok !== true) return { kind: "unknown" };
    const answer = body.answer ?? vote.answer;
    return { kind: "stored", answer, earlier: JSON.stringify(answer) !== JSON.stringify(vote.answer) };
  } catch {
    return { kind: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}
