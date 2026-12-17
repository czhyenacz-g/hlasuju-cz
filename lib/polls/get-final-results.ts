import "server-only";
import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { polls, questions, votes } from "../../db/schema.ts";
import { questionMediaColumns, toPublicLink, toQuestionImages, toQuestionLink } from "./question-media.ts";
import { closeIfPastDeadline } from "./end-poll.ts";
import { fromAnswerColumns } from "./question-types/answers.ts";
import { loadQuestionResults, questionTypeColumns } from "./question-types/load-results.ts";
import type { Answer, FinalResultsQuestion, FinalResultsView, QuestionType } from "./types.ts";

export type FinalResultsResult =
  | { ok: true; results: FinalResultsView }
  | { ok: false; reason: "poll_not_found" | "poll_not_closed" | "not_voted" };

type ResultsPoll = { id: number; title: string | null; status: string; mode: string; closesAt: Date | null };

/**
 * Kdo smí vidět výsledky — jediné místo, sdílí ho finální výsledky i výpis
 * odpovědí (question-types/question-answers.ts). Živé hlasování: všichni po
 * ukončení. Veřejná anketa: průběžně jen ten, kdo už hlasoval (nejdřív
 * hlas, pak výsledky), po ukončení všichni.
 */
export async function checkPublicResultsAccess(
  publicCode: string,
  participantId: string | null
): Promise<{ ok: true; poll: ResultsPoll; live: boolean } | { ok: false; reason: "poll_not_found" | "poll_not_closed" | "not_voted" }> {
  const db = getDb();
  const [poll] = await db
    .select({ id: polls.id, title: polls.title, status: polls.status, mode: polls.mode, closesAt: polls.closesAt })
    .from(polls)
    .where(and(eq(polls.publicCode, publicCode), gt(polls.expiresAt, new Date())))
    .limit(1);

  if (!poll) return { ok: false, reason: "poll_not_found" };
  if (await closeIfPastDeadline(poll)) return checkPublicResultsAccess(publicCode, participantId);
  const live = poll.status !== "closed";
  if (live && poll.mode !== "self_service") return { ok: false, reason: "poll_not_closed" };
  if (live) {
    if (!participantId) return { ok: false, reason: "not_voted" };
    const [mine] = await db
      .select({ id: votes.id })
      .from(votes)
      .innerJoin(questions, eq(votes.questionId, questions.id))
      .where(and(eq(questions.pollId, poll.id), eq(votes.participantId, participantId)))
      .limit(1);
    if (!mine) return { ok: false, reason: "not_voted" };
  }
  return { ok: true, poll, live };
}

/**
 * Finální výsledky pro účastníky — JEN pro ukončené hlasování. Během
 * živého hlasování by jinak kdokoli s 6místným kódem viděl i nespuštěné
 * otázky a průběžné výsledky (a v budoucím soutěžním režimu správné
 * odpovědi). I po ukončení vrací jen otázky, které moderátor opravdu
 * spustil — nikdy nespuštěné "připravené".
 *
 * NIKDY nevrací moderatorToken, e-mail moderátora ani cizí participant
 * ID — jen to, jestli DANÝ participantId u dané otázky hlasoval.
 */
export async function getFinalResults(publicCode: string, participantId: string | null): Promise<FinalResultsResult> {
  const access = await checkPublicResultsAccess(publicCode, participantId);
  if (!access.ok) return access;
  // Správná odpověď se během veřejné ankety neprozradí nikomu — až po ukončení.
  const { poll, live } = access;
  const db = getDb();

  const questionRows = await db
    .select({
      id: questions.id,
      text: questions.text,
      position: questions.position,
      correctOptionId: questions.correctOptionId,
      ...questionTypeColumns,
      ...questionMediaColumns,
    })
    .from(questions)
    .where(and(eq(questions.pollId, poll.id), ne(questions.status, "prepared")))
    .orderBy(questions.position);

  const resultsByQuestion = await loadQuestionResults(questionRows);

  const answersByQuestion = new Map<number, Answer>();
  const questionIds = questionRows.map((q) => q.id);
  if (participantId && questionIds.length > 0) {
    const myVotes = await db
      .select()
      .from(votes)
      .where(and(inArray(votes.questionId, questionIds), eq(votes.participantId, participantId)));
    for (const vote of myVotes) {
      const answer = fromAnswerColumns(vote);
      if (answer) answersByQuestion.set(vote.questionId, answer);
    }
  }

  const questionViews: FinalResultsQuestion[] = questionRows.map((q) => {
    const loaded = resultsByQuestion.get(q.id)!;
    const answer = answersByQuestion.get(q.id) ?? null;
    return {
      id: q.id,
      questionType: q.questionType as QuestionType,
      settings: q.settings,
      results: loaded.results,
      participantAnswer: answer,
      text: q.text,
      position: q.position,
      images: toQuestionImages(q),
      link: toPublicLink(toQuestionLink(q)),
      options: loaded.options,
      correctOptionId: live ? null : q.correctOptionId,
      correctAnswer: live ? null : q.correctAnswer,
      totalVotes: loaded.respondents,
      participantSelectedOptionId: answer && "optionId" in answer ? answer.optionId : null,
    };
  });

  return {
    ok: true,
    results: {
      title: poll.title,
      pollStatus: poll.status as FinalResultsView["pollStatus"],
      mode: poll.mode as FinalResultsView["mode"],
      closesAt: poll.closesAt?.toISOString() ?? null,
      questions: questionViews,
    },
  };
}
