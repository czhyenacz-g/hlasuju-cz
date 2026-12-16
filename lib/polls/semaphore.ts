import "server-only";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { options, polls, questions, votes } from "../../db/schema.ts";
import { LIMITS } from "./limits.ts";
import { normalizeEmail } from "./support-request.ts";
import { generateModeratorToken, generatePublicCode } from "./tokens.ts";
import { SEMAPHORE_STATES, type SemaphoreStateKey } from "./semaphore-states.ts";

/**
 * Hlasovací semafor = běžné živé hlasování (polls, mode "live") s jediným
 * slajdem typu "semaphore" a třemi pevnými odpověďmi (zelená / žlutá /
 * červená). Reakce jsou obyčejné hlasy (votes): jeden řádek na účastníka,
 * další klepnutí ho přepíše a obnoví čas (cast-vote.ts). Platí jen
 * reakce mladší než SEMAPHORE_REACTION_TTL_SECONDS.
 *
 * Slajd "active" = semafor běží, jinak stojí. Spuštění smaže reakce
 * předchozího běhu; kód a QR zůstávají.
 */
export const SEMAPHORE_KIND = "semaphore";
export const SEMAPHORE_TITLE = "Hlasovací semafor";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

function semaphoreExpiresAt(now = new Date()) {
  return new Date(now.getTime() + LIMITS.SEMAPHORE_TTL_DAYS * DAY_MS);
}

/** Prodlouží platnost na SEMAPHORE_TTL_DAYS od teď (nikdy nezkrátí). */
function extendSemaphoreExpiry() {
  return sql`greatest(${polls.expiresAt}, ${semaphoreExpiresAt().toISOString()}::timestamptz)`;
}

/** Podmínka „reakce ještě platí“ (hodiny databáze). */
export const freshReaction = sql`${votes.createdAt} > now() - make_interval(secs => ${LIMITS.SEMAPHORE_REACTION_TTL_SECONDS})`;

/**
 * Najde platný semafor pro e-mail, nebo založí nový. Souběžné žádosti se
 * stejnou adresou serializuje transakční zámek — vznikne nejvýš jeden.
 * Výsledek (moderátorský odkaz) se posílá JEN e-mailem, nikdy do
 * odpovědi návštěvníkovi.
 */
export async function findOrCreateSemaphore(rawEmail: string): Promise<{ created: boolean; publicCode: string; moderatorToken: string }> {
  const email = normalizeEmail(rawEmail);
  for (let attempt = 0; ; attempt++) {
    try {
      return await getDb().transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`semafor:${email}`}))`);
        const [existing] = await tx
          .select({ id: polls.id, publicCode: polls.publicCode, moderatorToken: polls.moderatorToken })
          .from(polls)
          .innerJoin(questions, eq(questions.pollId, polls.id))
          .where(and(sql`lower(${polls.email}) = ${email}`, eq(questions.kind, SEMAPHORE_KIND), eq(polls.status, "active"), gt(polls.expiresAt, new Date())))
          .orderBy(desc(polls.createdAt))
          .limit(1);
        if (existing) {
          await tx.update(polls).set({ expiresAt: extendSemaphoreExpiry() }).where(eq(polls.id, existing.id));
          return { created: false, publicCode: existing.publicCode, moderatorToken: existing.moderatorToken };
        }

        const publicCode = generatePublicCode();
        const moderatorToken = generateModeratorToken();
        const [poll] = await tx
          .insert(polls)
          .values({ title: SEMAPHORE_TITLE, publicCode, moderatorToken, email, mode: "live", status: "active", expiresAt: semaphoreExpiresAt() })
          .returning({ id: polls.id });
        const [slide] = await tx
          .insert(questions)
          .values({ pollId: poll.id, kind: SEMAPHORE_KIND, text: SEMAPHORE_TITLE, position: 0, status: "prepared", showTimer: false })
          .returning({ id: questions.id });
        await tx.insert(options).values(SEMAPHORE_STATES.map((state, position) => ({ questionId: slide.id, text: state.label, position })));
        // Slajd je pořád „promítaný“ — účastníci podle něj poznají semafor.
        await tx.update(polls).set({ activeQuestionId: slide.id }).where(eq(polls.id, poll.id));
        return { created: true, publicCode, moderatorToken };
      });
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: string }).code : undefined;
      // 23505 = kolize veřejného kódu, zkusit znovu s novým.
      if (code !== "23505" || attempt >= MAX_CODE_ATTEMPTS - 1) throw error;
    }
  }
}

export type SemaphoreView = {
  publicCode: string;
  running: boolean;
  /** Platné reakce (posledních 60 s) podle stavu — jen počty, žádná procenta. */
  counts: Record<SemaphoreStateKey, number>;
};

async function loadSemaphore(moderatorToken: string) {
  const [row] = await getDb()
    .select({ pollId: polls.id, publicCode: polls.publicCode, slideId: questions.id, status: questions.status })
    .from(polls)
    .innerJoin(questions, eq(questions.pollId, polls.id))
    .where(and(eq(polls.moderatorToken, moderatorToken), eq(polls.status, "active"), gt(polls.expiresAt, new Date()), eq(questions.kind, SEMAPHORE_KIND)))
    .limit(1);
  return row ?? null;
}

/** `null` = token nepatří platnému semaforu. */
export async function getSemaphoreView(moderatorToken: string): Promise<SemaphoreView | null> {
  const semaphore = await loadSemaphore(moderatorToken);
  if (!semaphore) return null;
  const rows = await getDb()
    .select({ position: options.position, count: sql<number>`count(${votes.id})`.mapWith(Number) })
    .from(options)
    .leftJoin(votes, and(eq(votes.optionId, options.id), freshReaction))
    .where(eq(options.questionId, semaphore.slideId))
    .groupBy(options.id, options.position);
  const counts = { green: 0, yellow: 0, red: 0 };
  for (const row of rows) {
    const state = SEMAPHORE_STATES[row.position];
    if (state) counts[state.key] = row.count;
  }
  return { publicCode: semaphore.publicCode, running: semaphore.status === "active", counts };
}

/**
 * Spustit = čisté reakce + běží (platnost semaforu se prodlouží).
 * Zastavit = reakce se nepřijímají. Zámek řádku slajdu drží i zápis
 * reakce (cast-vote.ts), takže po zastavení se žádná nezapíše.
 */
export async function setSemaphoreRunning(moderatorToken: string, running: boolean): Promise<boolean> {
  const semaphore = await loadSemaphore(moderatorToken);
  if (!semaphore) return false;
  await getDb().transaction(async (tx) => {
    await tx.select({ id: questions.id }).from(questions).where(eq(questions.id, semaphore.slideId)).for("update");
    if (running) {
      await tx.delete(votes).where(eq(votes.questionId, semaphore.slideId));
      await tx.update(questions).set({ status: "active", timerStartedAt: sql`now()`, timerStoppedAt: null }).where(eq(questions.id, semaphore.slideId));
      await tx.update(polls).set({ expiresAt: extendSemaphoreExpiry() }).where(eq(polls.id, semaphore.pollId));
    } else {
      await tx.update(questions).set({ status: "ended", timerStoppedAt: sql`now()` }).where(and(eq(questions.id, semaphore.slideId), eq(questions.status, "active")));
    }
  });
  return true;
}

/** Je moderátorský token semafor? (pro výběr obrazovky a ochranu editoru) */
export async function isSemaphoreModeratorToken(moderatorToken: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: questions.id })
    .from(polls)
    .innerJoin(questions, eq(questions.pollId, polls.id))
    .where(and(eq(polls.moderatorToken, moderatorToken), eq(questions.kind, SEMAPHORE_KIND)))
    .limit(1);
  return Boolean(row);
}

/** Je veřejný kód semafor? (stránka účastníka) */
export async function isSemaphorePublicCode(publicCode: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: questions.id })
    .from(polls)
    .innerJoin(questions, eq(questions.pollId, polls.id))
    .where(and(eq(polls.publicCode, publicCode), gt(polls.expiresAt, new Date()), eq(questions.kind, SEMAPHORE_KIND)))
    .limit(1);
  return Boolean(row);
}
