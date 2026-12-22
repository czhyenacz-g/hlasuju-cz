import "server-only";
import { isDeepStrictEqual } from "node:util";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { options, participants, polls, questions, votes } from "../../db/schema.ts";
import { closeIfPastDeadline } from "./end-poll.ts";
import { extendedExpiresAt } from "./expiry.ts";
import { LIMITS } from "./limits.ts";
import { fromAnswerColumns, parseAnswer, toAnswerColumns } from "./question-types/answers.ts";
import type { Answer, QuestionType } from "./types.ts";

export type CastVoteResult =
  /**
   * `answer` = odpověď, která je opravdu uložená a počítá se. U opakovaného
   * požadavku (`duplicate`) je to ta první; `different` = účastník teď
   * poslal jinou. Klient ukazuje vždy `answer`, ne to, co odeslal.
   */
  | { ok: true; kind: "question" | "semaphore"; answer: Answer; duplicate: boolean; different: boolean }
  | {
      ok: false;
      reason: "poll_not_found" | "poll_closed" | "question_not_active" | "option_not_found" | "invalid_participant" | "name_required";
    }
  /** Odpověď neodpovídá typu nebo nastavení otázky; `message` je pro účastníka. */
  | { ok: false; reason: "invalid_answer"; message: string };

const MAX_PARTICIPANT_ID_LENGTH = 64;

/**
 * Zapíše hlas. Ochrana proti dvojitému hlasování je primárně DB unique
 * constraint (questionId, participantId) — kolize se bere jako úspěch
 * (idempotentní), ale vrátí se odpověď, která už uložená je. Jinak by
 * telefon po opakovaném odeslání ukazoval jinou odpověď, než se počítá.
 *
 * `questionId` musí být PRÁVĚ aktuálně aktivní otázka daného pollu ve
 * stavu "active" — hlasování na starou/budoucí otázku se odmítne
 * (chrání i proti hlasům poslaným po "Ukončit otázku" a po ukončení
 * celého hlasování).
 *
 * `answer` je syrová odpověď z požadavku; tvar i rozsah podle typu otázky
 * ověřuje parseAnswer (question-types/answers.ts).
 */
export async function castVote(
  publicCode: string,
  questionId: number,
  answer: unknown,
  participantId: string
): Promise<CastVoteResult> {
  if (
    typeof participantId !== "string" ||
    participantId.length === 0 ||
    participantId.length > MAX_PARTICIPANT_ID_LENGTH
  ) {
    return { ok: false, reason: "invalid_participant" };
  }

  const db = getDb();

  const [poll] = await db
    .select({
      id: polls.id,
      status: polls.status,
      activeQuestionId: polls.activeQuestionId,
      requireParticipantName: polls.requireParticipantName,
      mode: polls.mode,
      expiresAt: polls.expiresAt,
      closesAt: polls.closesAt,
    })
    .from(polls)
    .where(and(eq(polls.publicCode, publicCode), gt(polls.expiresAt, new Date())))
    .limit(1);

  if (!poll) return { ok: false, reason: "poll_not_found" };
  if (poll.status !== "active") return { ok: false, reason: "poll_closed" };
  if (await closeIfPastDeadline(poll)) return { ok: false, reason: "poll_closed" };
  if (poll.activeQuestionId !== questionId) return { ok: false, reason: "question_not_active" };

  // Rozhodující je stav otázky v okamžiku zápisu, ne při čtení výš: zápis
  // hlasu drží sdílený zámek řádku otázky (FOR SHARE), takže uzavření
  // otázky (navigace „Další“, „Ukončit otázku“) na něj počká, nebo naopak
  // hlas uvidí už uzavřenou otázku a odmítne se. Opožděná odpověď po
  // uzavření se tak nikdy nezapíše. Tentýž zámek drží i editor veřejné
  // ankety (FOR UPDATE, update-poll-content.ts), takže se odpověď vždy
  // ověřuje proti typu a možnostem, které platí i při zápisu.
  let result: CastVoteResult;
  try {
    result = await db.transaction(async (tx): Promise<CastVoteResult> => {
      const [question] = await tx
        .select({ kind: questions.kind, status: questions.status, questionType: questions.questionType, settings: questions.settings, imageUrl: questions.imageUrl })
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.pollId, poll.id), inArray(questions.kind, ["question", "semaphore"])))
        .limit(1)
        .for("share");
      if (!question) return { ok: false, reason: "option_not_found" };

      const questionType = question.questionType as QuestionType;
      const questionOptions = await tx.select({ id: options.id }).from(options).where(eq(options.questionId, questionId));
      const parsed = parseAnswer({ questionType, settings: question.settings, options: questionOptions }, answer);
      if (!parsed.ok) return questionType === "single" ? { ok: false, reason: "option_not_found" } : { ok: false, reason: "invalid_answer", message: parsed.error };
      // Bod v obrázku bez obrázku (nahrání se nepovedlo) by neměl k čemu patřit.
      if (questionType === "pin_on_image" && !question.imageUrl) return { ok: false, reason: "invalid_answer", message: "U otázky chybí obrázek." };

      // Jmenovité hlasování: hlas jen od účastníka, který už zadal jméno.
      if (poll.requireParticipantName) {
        const [registered] = await tx
          .select({ id: participants.id })
          .from(participants)
          .where(and(eq(participants.pollId, poll.id), eq(participants.participantId, participantId)))
          .limit(1);
        if (!registered) return { ok: false, reason: "name_required" };
      }

      if (question.status !== "active") return { ok: false, reason: "question_not_active" };
      const columns = toAnswerColumns(parsed.answer);
      if (question.kind === "semaphore") {
        // Semafor: jeden aktuální stav na účastníka — další klepnutí ho
        // změní a obnoví čas platnosti (lib/polls/semaphore.ts).
        await tx
          .insert(votes)
          .values({ questionId, participantId, ...columns })
          .onConflictDoUpdate({ target: [votes.questionId, votes.participantId], set: { ...columns, createdAt: sql`now()` } });
        return { ok: true, kind: "semaphore", answer: parsed.answer, duplicate: false, different: false };
      }
      const inserted = await tx
        .insert(votes)
        .values({ questionId, participantId, ...columns })
        .onConflictDoNothing({ target: [votes.questionId, votes.participantId] })
        .returning({ id: votes.id });
      if (inserted.length > 0) return { ok: true, kind: "question", answer: parsed.answer, duplicate: false, different: false };

      // Už hlasoval(a) u téhle otázky — platí uložená odpověď.
      const [stored] = await tx
        .select({
          optionId: votes.optionId,
          answerOptionIds: votes.answerOptionIds,
          answerText: votes.answerText,
          answerValue: votes.answerValue,
          answerPoints: votes.answerPoints,
        })
        .from(votes)
        .where(and(eq(votes.questionId, questionId), eq(votes.participantId, participantId)))
        .limit(1);
      const answerStored = stored ? fromAnswerColumns(stored) : null;
      if (!answerStored) throw new Error("Uložený hlas nejde přečíst.");
      return { ok: true, kind: "question", answer: answerStored, duplicate: true, different: !isDeepStrictEqual(stored, columns) };
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: string }).code : undefined;
    // 23503: odpověď mezitím odstranila editace veřejné ankety (před prvním hlasem).
    if (code === "23503") return { ok: false, reason: "option_not_found" };
    throw error;
  }
  if (!result.ok) return result;

  // Veřejná anketa žije, dokud se hlasuje: platnost 30 dní od posledního
  // hlasu. Zapisuje se nejvýš jednou za den, ne při každém hlasu. Hlas už
  // je uložený — chyba tady nesmí účastníkovi ohlásit neúspěch.
  if (poll.mode === "self_service" && poll.expiresAt.getTime() < Date.now() + (LIMITS.POLL_TTL_DAYS - 1) * 24 * 60 * 60 * 1000) {
    try {
      await db.update(polls).set({ expiresAt: extendedExpiresAt() }).where(eq(polls.id, poll.id));
    } catch (error) {
      console.error("Prodloužení platnosti ankety selhalo:", error instanceof Error ? error.message : error);
    }
  }

  return result;
}
