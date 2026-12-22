import "server-only";
import { and, asc, count, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { options, participants, polls, questions, votes } from "../../db/schema.ts";
import { formatAnswer, fromAnswerColumns } from "./question-types/answers.ts";
import type { ExportAnswer } from "./question-types/csv.ts";
import { evaluateAnswer } from "./question-types/correct.ts";
import type { Answer, CorrectAnswer, QuestionResponseRow, QuestionResponsesPage, QuestionType } from "./types.ts";

export const RESPONSES_PAGE_SIZE = 100;

type Db = ReturnType<typeof getDb>;

/**
 * Jména hlasování s pořadím mezi jmenovci („Anna (2)“) podle času zadání
 * jména, včetně těch, kdo ještě nehlasovali. Jediný zdroj číslování pro
 * žebříček, detail odpovědí i CSV — jinak by „Anna (1)“ byla v každém
 * výstupu někdo jiný.
 */
export function numberedNames(db: Db, pollId: number) {
  return db
    .select({
      participantId: participants.participantId,
      name: participants.name,
      nameIndex: sql<number>`(row_number() over (partition by lower(${participants.name}) order by ${participants.createdAt}, ${participants.participantId}))::int`.as(
        "name_index"
      ),
      nameCount: sql<number>`(count(*) over (partition by lower(${participants.name})))::int`.as("name_count"),
    })
    .from(participants)
    .where(eq(participants.pollId, pollId))
    .as("named");
}

/**
 * Účastníci hlasování očíslovaní podle prvního hlasu — stabilní pořadí
 * pro „Anonymní účastník N“ napříč otázkami, bez zobrazení participant
 * ID. Stejné pořadí používá žebříček (get-moderator-poll.ts).
 */
export function rankedParticipants(db: Db, pollId: number) {
  const named = numberedNames(db, pollId);
  return db
    .select({
      participantId: votes.participantId,
      name: named.name,
      n: sql<number>`(row_number() over (order by min(${votes.createdAt}), min(${votes.id})))::int`.as("n"),
      nameIndex: named.nameIndex,
      nameCount: named.nameCount,
    })
    .from(votes)
    .innerJoin(questions, eq(votes.questionId, questions.id))
    .leftJoin(named, eq(named.participantId, votes.participantId))
    .where(eq(questions.pollId, pollId))
    .groupBy(votes.participantId, named.name, named.nameIndex, named.nameCount)
    .as("ranked");
}

export function toLabel(row: { name: string | null; n: number; nameIndex: number | null; nameCount: number | null }): string {
  if (!row.name) return `Anonymní účastník ${row.n}`;
  return (row.nameCount ?? 1) > 1 ? `${row.name} (${row.nameIndex})` : row.name;
}

const answerColumns = {
  optionId: votes.optionId,
  answerOptionIds: votes.answerOptionIds,
  answerText: votes.answerText,
  answerValue: votes.answerValue,
  answerPoints: votes.answerPoints,
};

/** Texty odpovědí hlasování podle ID (pro převod odpovědi na text). */
async function loadOptionTexts(db: Db, pollId: number) {
  const rows = await db
    .select({ id: options.id, text: options.text, questionId: options.questionId })
    .from(options)
    .innerJoin(questions, eq(options.questionId, questions.id))
    .where(eq(questions.pollId, pollId))
    .orderBy(options.position);
  const texts = new Map(rows.map((row) => [row.id, row.text]));
  const optionText = (id: number) => texts.get(id);
  /** ID možností otázky v pořadí z editoru (vyhodnocení seřazení a více možností). */
  optionText.idsOf = (questionId: number) => rows.filter((row) => row.questionId === questionId).map((row) => row.id);
  return optionText;
}

type CorrectSource = { questionType: string; status: string; correctOptionId: number | null; correctAnswer: CorrectAnswer | null };

/** Správnost odpovědi — jen u ukončené otázky, stejně jako všude jinde. */
function correctness(question: CorrectSource, optionIds: number[], answer: Answer | null): boolean | null {
  if (question.status !== "ended") return null;
  return evaluateAnswer({ questionType: question.questionType as QuestionType, correctOptionId: question.correctOptionId, correctAnswer: question.correctAnswer, optionIds }, answer);
}

async function findPoll(db: Db, moderatorToken: string) {
  const [poll] = await db
    .select({ id: polls.id })
    .from(polls)
    .where(and(eq(polls.moderatorToken, moderatorToken), gt(polls.expiresAt, new Date())))
    .limit(1);
  return poll ?? null;
}

/**
 * Individuální odpovědi u jedné otázky — JEN pro moderátora (volá se
 * přes moderátorský token). Stránkované, jeden dotaz na stránku.
 */
export async function getQuestionResponses(
  moderatorToken: string,
  questionId: number,
  offset: number
): Promise<QuestionResponsesPage | null> {
  const db = getDb();
  const poll = await findPoll(db, moderatorToken);
  if (!poll) return null;

  const [question] = await db
    .select({ id: questions.id, correctOptionId: questions.correctOptionId, correctAnswer: questions.correctAnswer, status: questions.status, questionType: questions.questionType })
    .from(questions)
    .where(and(eq(questions.id, questionId), eq(questions.pollId, poll.id)))
    .limit(1);
  if (!question) return null;

  const ranked = rankedParticipants(db, poll.id);
  const optionText = await loadOptionTexts(db, poll.id);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        name: ranked.name,
        n: ranked.n,
        nameIndex: ranked.nameIndex,
        nameCount: ranked.nameCount,
        ...answerColumns,
      })
      .from(votes)
      .innerJoin(ranked, eq(ranked.participantId, votes.participantId))
      .where(eq(votes.questionId, question.id))
      .orderBy(asc(ranked.n))
      .limit(RESPONSES_PAGE_SIZE)
      .offset(offset),
    db.select({ total: count() }).from(votes).where(eq(votes.questionId, question.id)),
  ]);

  return {
    questionId: question.id,
    total,
    offset,
    rows: rows.map(
      (row): QuestionResponseRow => ({
        label: toLabel(row),
        optionText: formatAnswer(question.questionType as QuestionType, fromAnswerColumns(row), optionText),
        correct: correctness(question, optionText.idsOf(question.id), fromAnswerColumns(row)),
      })
    ),
  };
}

export type PollResponseRow = QuestionResponseRow & { questionPosition: number; questionText: string };

/** Všechny individuální odpovědi spuštěných otázek (CSV pro moderátora jmenovitého hlasování). */
export async function getPollResponses(pollId: number): Promise<PollResponseRow[]> {
  const db = getDb();
  const ranked = rankedParticipants(db, pollId);
  const optionText = await loadOptionTexts(db, pollId);
  const rows = await db
    .select({
      name: ranked.name,
      n: ranked.n,
      nameIndex: ranked.nameIndex,
      nameCount: ranked.nameCount,
      ...answerColumns,
      questionType: questions.questionType,
      questionPosition: questions.position,
      questionText: questions.text,
      questionStatus: questions.status,
      correctOptionId: questions.correctOptionId,
      correctAnswer: questions.correctAnswer,
      questionId: questions.id,
    })
    .from(votes)
    .innerJoin(ranked, eq(ranked.participantId, votes.participantId))
    .innerJoin(questions, eq(questions.id, votes.questionId))
    .where(and(eq(questions.pollId, pollId), ne(questions.status, "prepared")))
    .orderBy(asc(questions.position), asc(ranked.n));

  return rows.map((row) => ({
    label: toLabel(row),
    optionText: formatAnswer(row.questionType as QuestionType, fromAnswerColumns(row), optionText),
    correct: correctness({ ...row, status: row.questionStatus }, optionText.idsOf(row.questionId), fromAnswerColumns(row)),
    questionPosition: row.questionPosition,
    questionText: row.questionText,
  }));
}

/**
 * Jednotlivé odpovědi pro CSV otázek, jejichž výsledek netvoří jen počty
 * (otevřené odpovědi, body v obrázku), od nejstarší. Označení účastníka jen
 * u jmenovitého hlasování — v anonymním by stejné číslo napříč otázkami
 * zbytečně spojovalo odpovědi jednoho člověka.
 */
export async function getExportAnswers(pollId: number, named: boolean, questionIds: number[]): Promise<Map<number, ExportAnswer[]>> {
  const result = new Map<number, ExportAnswer[]>(questionIds.map((id) => [id, []]));
  if (questionIds.length === 0) return result;
  const db = getDb();
  const base = { questionId: votes.questionId, text: votes.answerText, points: votes.answerPoints };
  const ranked = rankedParticipants(db, pollId);
  const rows = named
    ? (
        await db
          .select({ ...base, name: ranked.name, n: ranked.n, nameIndex: ranked.nameIndex, nameCount: ranked.nameCount })
          .from(votes)
          .innerJoin(ranked, eq(ranked.participantId, votes.participantId))
          .where(inArray(votes.questionId, questionIds))
          .orderBy(asc(votes.id))
      ).map((row) => ({ ...row, label: toLabel(row) }))
    : (await db.select(base).from(votes).where(inArray(votes.questionId, questionIds)).orderBy(asc(votes.id))).map((row) => ({ ...row, label: null }));
  for (const row of rows) result.get(row.questionId)?.push({ label: row.label, text: row.text, points: row.points });
  return result;
}
