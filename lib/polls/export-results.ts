import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { polls } from "../../db/schema.ts";
import { toCsv } from "../csv.ts";
import { buildResultsCsv } from "../email/send-results-email.ts";
import { getModeratorPoll } from "./get-moderator-poll.ts";
import { getExportAnswers } from "./get-question-responses.ts";
import { questionCsvRows, type ExportAnswer } from "./question-types/csv.ts";
import type { ModeratorPollView, ModeratorQuestionView } from "./types.ts";

export type ExportQuestion = ModeratorQuestionView & { answers?: ExportAnswer[] };

/** Spuštěné otázky i s jednotlivými odpověďmi tam, kde je CSV potřebuje. */
export async function loadExportQuestions(pollId: number, view: ModeratorPollView, questionId?: number): Promise<ExportQuestion[]> {
  const launched = view.questions.filter((question) => question.kind === "question" && question.status !== "prepared" && (questionId === undefined || question.id === questionId));
  const detailed = launched.filter((question) => question.questionType === "open" || question.questionType === "pin_on_image").map((question) => question.id);
  const answers = await getExportAnswers(pollId, view.requireParticipantName, detailed);
  return launched.map((question) => ({ ...question, answers: answers.get(question.id) }));
}

/**
 * CSV pro moderátora: celé hlasování, nebo jedna otázka se sloupci podle
 * jejího typu. `null` = neplatný token nebo nespuštěná/cizí otázka.
 */
export async function exportResultsCsv(moderatorToken: string, questionId?: number): Promise<{ filename: string; csv: string } | null> {
  const [poll] = await getDb()
    .select({ id: polls.id })
    .from(polls)
    .where(and(eq(polls.moderatorToken, moderatorToken), gt(polls.expiresAt, new Date())))
    .limit(1);
  const view = poll && (await getModeratorPoll(moderatorToken));
  if (!view) return null;

  const questions = await loadExportQuestions(poll.id, view, questionId);
  if (questionId === undefined) return { filename: `vysledky-${view.publicCode}.csv`, csv: buildResultsCsv({ questions }) };
  if (questions.length === 0) return null;
  const number = view.questions.filter((question) => question.kind === "question" && question.status !== "prepared").findIndex((question) => question.id === questionId) + 1;
  return { filename: `vysledky-${view.publicCode}-otazka-${number}.csv`, csv: toCsv(questionCsvRows(questions[0])) };
}
