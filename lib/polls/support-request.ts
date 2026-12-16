import "server-only";
import { and, eq, isNull, lt, ne, notExists, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { polls, questions, supportRequests } from "../../db/schema.ts";

/**
 * Společná normalizace i pro semafor (semaphore.ts): ořez + malá písmena. Uložené `polls.email` je jen oříznuté
 * (validate.ts), proto se v SQL porovnává `lower(trim(email))`.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Rezervace bez výsledku (pád procesu mezi rezervací a odesláním) po této době propadne. */
export const STALE_CLAIM_MS = 15 * 60 * 1000;

/**
 * Rezervuje jednorázovou žádost o příspěvek pro nově vytvořenou
 * prezentaci `publicCode`. Vrací true jen když pořadatel už dřív
 * vytvořil jinou prezentaci (včetně historických před zavedením žádosti)
 * a žádost ještě nedostal ani ji právě neodesílá jiný požadavek.
 *
 * Volající pak musí zavolat `markSupportRequestSent` (Resend e-mail
 * přijal), nebo `releaseSupportRequest` (odeslání selhalo).
 */
export async function claimSupportRequest(rawEmail: string, publicCode: string): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  if (!email) return false;
  const db = getDb();

  const previous = await db
    .select({ id: polls.id })
    .from(polls)
    .where(
      and(
        sql`lower(trim(${polls.email})) = ${email}`,
        ne(polls.publicCode, publicCode),
        // Hlasovací semafor není prezentace — sám o sobě žádost nespustí.
        notExists(db.select({ id: questions.id }).from(questions).where(and(eq(questions.pollId, polls.id), eq(questions.kind, "semaphore"))))
      )
    )
    .limit(1);
  if (previous.length === 0) return false;

  // Atomicky: nový řádek, nebo převzetí propadlé rezervace, která nebyla odeslána.
  const now = new Date();
  const claimed = await db
    .insert(supportRequests)
    .values({ email, claimedAt: now })
    .onConflictDoUpdate({
      target: supportRequests.email,
      set: { claimedAt: now },
      setWhere: and(isNull(supportRequests.sentAt), lt(supportRequests.claimedAt, new Date(now.getTime() - STALE_CLAIM_MS))),
    })
    .returning({ email: supportRequests.email });
  return claimed.length > 0;
}

export async function markSupportRequestSent(rawEmail: string): Promise<void> {
  await getDb().update(supportRequests).set({ sentAt: new Date() }).where(eq(supportRequests.email, normalizeEmail(rawEmail)));
}

export async function releaseSupportRequest(rawEmail: string): Promise<void> {
  await getDb()
    .delete(supportRequests)
    .where(and(eq(supportRequests.email, normalizeEmail(rawEmail)), isNull(supportRequests.sentAt)));
}
