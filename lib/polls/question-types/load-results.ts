import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "../../../db/index.ts";
import { options, questions, votes } from "../../../db/schema.ts";
import type { QuestionResults, QuestionSettings, QuestionType } from "../types.ts";
import { buildResults, type RawTally } from "./results.ts";

export type LoadedResults = {
  options: { id: number; text: string; votes: number }[];
  /** Počet respondentů = řádků ve votes. */
  respondents: number;
  results: QuestionResults;
};

type QuestionRow = { id: number; questionType: string; settings: QuestionSettings | null };

/**
 * Výsledky zadaných otázek jednoho hlasování — počítá databáze (GROUP BY),
 * texty otevřených odpovědí ani jednotlivé body se tu nenačítají (výpis je
 * stránkovaný zvlášť, viz question-answers.ts). Dotazy pro nové typy se
 * pošlou, jen když je hlasování obsahuje.
 */
export async function loadQuestionResults(rows: QuestionRow[], db: Pick<Db, "select"> = getDb()): Promise<Map<number, LoadedResults>> {
  const result = new Map<number, LoadedResults>();
  if (rows.length === 0) return result;
  const ids = rows.map((row) => row.id);
  const idsOf = (...types: QuestionType[]) => rows.filter((row) => types.includes(row.questionType as QuestionType)).map((row) => row.id);
  const selecting = idsOf("multiple", "ranking");
  const numeric = idsOf("rating", "scale", "number");
  const pins = idsOf("pin_on_image");

  const optionRows = await db
    .select({ id: options.id, questionId: options.questionId, text: options.text, votes: sql<number>`count(${votes.id})`.mapWith(Number) })
    .from(options)
    .leftJoin(votes, eq(votes.optionId, options.id))
    .where(inArray(options.questionId, ids))
    .groupBy(options.id)
    .orderBy(options.position);

  const respondentRows = await db
    .select({
      questionId: votes.questionId,
      respondents: sql<number>`count(*)`.mapWith(Number),
      points: sql<number>`coalesce(sum(jsonb_array_length(${votes.answerPoints})), 0)`.mapWith(Number),
    })
    .from(votes)
    .where(inArray(votes.questionId, ids))
    .groupBy(votes.questionId);

  const placementRows = selecting.length
    ? await db
        .select({
          questionId: votes.questionId,
          optionId: sql<number>`picked.option_id`.mapWith(Number),
          place: sql<number>`picked.place`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(votes)
        .innerJoin(sql`lateral unnest(${votes.answerOptionIds}) with ordinality as picked(option_id, place)`, sql`true`)
        .where(inArray(votes.questionId, selecting))
        .groupBy(votes.questionId, sql`picked.option_id`, sql`picked.place`)
    : [];

  const valueRows = numeric.length
    ? await db
        .select({ questionId: votes.questionId, value: votes.answerValue, count: sql<number>`count(*)`.mapWith(Number) })
        .from(votes)
        .where(and(inArray(votes.questionId, numeric), sql`${votes.answerValue} is not null`))
        .groupBy(votes.questionId, votes.answerValue)
    : [];

  for (const row of rows) {
    const questionType = row.questionType as QuestionType;
    const counted = respondentRows.find((item) => item.questionId === row.id);
    const tally: RawTally = {
      placements: placementRows.filter((item) => item.questionId === row.id),
      values: valueRows.filter((item) => item.questionId === row.id).map((item) => ({ value: item.value ?? 0, count: item.count })),
      points: pins.includes(row.id) ? (counted?.points ?? 0) : 0,
    };
    const questionOptions = optionRows
      .filter((option) => option.questionId === row.id)
      .map((option) => ({
        id: option.id,
        text: option.text,
        // U více možností se počty berou z pole vybraných odpovědí; u řazení zůstávají 0 (viz results.rows).
        votes: questionType === "multiple" ? tally.placements.filter((item) => item.optionId === option.id).reduce((sum, item) => sum + item.count, 0) : option.votes,
      }));
    result.set(row.id, {
      options: questionOptions,
      respondents: counted?.respondents ?? 0,
      results: buildResults({ questionType, settings: row.settings }, questionOptions, tally),
    });
  }
  return result;
}

/** Sloupce typu otázky pro `db.select({...})` — stejné ve všech pohledech. */
export const questionTypeColumns = { questionType: questions.questionType, settings: questions.settings, correctAnswer: questions.correctAnswer };
