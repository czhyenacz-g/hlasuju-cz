import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { polls, questions } from "../../db/schema.ts";
import { extendedExpiresAt } from "./expiry.ts";

export type EndPollResult = { ok: true } | { ok: false; reason: "poll_not_found" };

/**
 * Ukončí celé hlasování — účastníci přestanou moci hlasovat (viz
 * cast-vote.ts), výsledky i obsah jsou od teď neměnné (editor odmítá
 * uložení, viz update-poll-content.ts). Nevratné.
 */
export async function endPoll(moderatorToken: string): Promise<EndPollResult> {
  return getDb().transaction(async (tx): Promise<EndPollResult> => {
    const [poll] = await tx
      .select({ id: polls.id })
      .from(polls)
      .where(and(eq(polls.moderatorToken, moderatorToken), gt(polls.expiresAt, new Date())))
      .limit(1)
      .for("update");

    if (!poll) return { ok: false, reason: "poll_not_found" };
    await closePollRow(tx, poll.id);
    return { ok: true };
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function closePollRow(tx: Tx, pollId: number) {
  await tx
    .update(questions)
    .set({ status: "ended", timerStoppedAt: sql`now()` })
    .where(and(eq(questions.pollId, pollId), eq(questions.status, "active")));

  await tx.update(polls).set({ status: "closed", expiresAt: extendedExpiresAt() }).where(eq(polls.id, pollId));
}

/** Řádek ankety, podle kterého se pozná, že vypršel termín ukončení. */
export type DeadlineFields = { id: number; mode: string; status: string; closesAt: Date | null };

export function isPastDeadline(poll: DeadlineFields, now: Date = new Date()): boolean {
  return poll.mode === "self_service" && poll.status === "active" && poll.closesAt !== null && poll.closesAt.getTime() <= now.getTime();
}

/**
 * Veřejná anketa s datem ukončení: po termínu ji uzavře stejně jako
 * ruční „Ukončit anketu“ (lazy — při nejbližším čtení nebo hlasu, žádný
 * cron). Živých hlasování se netýká (closesAt mají vždy NULL), takže
 * prezentační režim nedostane žádný dotaz navíc. Vrací true, když
 * anketu právě uzavřel (nebo už je po termínu uzavřená).
 */
export async function closeIfPastDeadline(poll: DeadlineFields, now: Date = new Date()): Promise<boolean> {
  if (!isPastDeadline(poll, now)) return false;
  await getDb().transaction(async (tx) => {
    const [locked] = await tx
      .select({ status: polls.status })
      .from(polls)
      .where(eq(polls.id, poll.id))
      .limit(1)
      .for("update");
    if (locked?.status === "active") await closePollRow(tx, poll.id);
  });
  return true;
}
