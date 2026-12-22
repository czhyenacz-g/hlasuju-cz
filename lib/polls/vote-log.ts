import "server-only";
import { hashIdentifier } from "../rate-limit.ts";

export type VoteOutcome =
  /** Odpověď přijatá a uložená. */
  | "stored"
  /** Opakovaný požadavek, stejná odpověď už je uložená. */
  | "duplicate"
  /** Opakovaný požadavek s JINOU odpovědí — platí ta první. */
  | "duplicate_different"
  /** Odmítnuto, viz `reason`. */
  | "rejected"
  /** Neočekávaná chyba, viz `reason`. */
  | "error";

/**
 * Jeden řádek JSON na odeslanou odpověď (logy hostingu), aby šla reklamace
 * dohledat: přijato / uloženo / duplicita / odmítnuto a proč. Nikdy obsah
 * odpovědi, jméno ani IP; účastník jen jako zkrácený hash náhodného ID.
 * Postup hledání: docs/audit-hlasovani.md.
 */
export function logVote(entry: { outcome: VoteOutcome; reason?: string; questionId: unknown; participantId: unknown; startedAt: number }): void {
  const line = JSON.stringify({
    event: "vote",
    outcome: entry.outcome,
    reason: entry.reason,
    questionId: Number.isSafeInteger(entry.questionId) ? entry.questionId : null,
    participant: typeof entry.participantId === "string" ? hashIdentifier(entry.participantId) : null,
    ms: Date.now() - entry.startedAt,
  });
  if (entry.outcome === "error") console.error(line);
  else if (entry.outcome === "rejected" || entry.outcome === "duplicate_different") console.warn(line);
  else console.log(line);
}
