import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../../db/index.ts";
import { options, participants, polls, questions, votes } from "../../db/schema.ts";
import { computeLeaderboard, type LeaderboardSlide } from "../polls/leaderboard.ts";
import { LIMITS } from "../polls/limits.ts";
import { fromAnswerColumns, parseAnswer } from "../polls/question-types/answers.ts";
import { evaluateAnswer, isScored, validateCorrectAnswer } from "../polls/question-types/correct.ts";
import { loadQuestionResults } from "../polls/question-types/load-results.ts";
import type { QuestionType } from "../polls/types.ts";

/** Hlas zapsaný těsně kolem uzavření je v pořádku (created_at = začátek transakce). */
const CLOSE_TOLERANCE_MS = 5000;

type Problem =
  /** Víc hlasů jednoho účastníka u jedné otázky. */
  | "duplicate_vote"
  /** Prázdný hlas, hlas ve špatném sloupci, cizí možnost, mimo rozsah. */
  | "invalid_answer"
  /** Správná odpověď ukazuje na neexistující možnost nebo neplatný interval. */
  | "invalid_correct_answer"
  | "vote_on_unopened_question"
  | "vote_after_close"
  /** Jmenovité hlasování: hlas bez zadaného jména. */
  | "vote_without_name"
  /** Součet hlasů u možností nesedí s počtem respondentů. */
  | "option_sum_mismatch"
  /** Body v žebříčku nesedí s nezávislým součtem z jednotlivých hlasů. */
  | "leaderboard_mismatch";

export type VoteAudit = {
  checked: { polls: number; questions: number; votes: number; leaderboards: number; largestPoll: number };
  problems: Partial<Record<Problem, { count: number; questionIds: number[] }>>;
  /** Není chyba, ale vysvětluje časté dotazy na body. */
  notes: { pollsWithSameNames: number; speedBonusQuestions: number; scoredPollsWithoutLeaderboard: number; pollsWithScoredQuestionAfterLastLeaderboard: number };
};

/**
 * Kontrola uložených hlasů a z nich počítaných výsledků. Jen čte (skript
 * scripts/audit-votes.ts ji navíc pouští v transakci READ ONLY) a nevrací
 * nic o účastnících — jen počty a ID otázek.
 */
export async function auditVotes(db: Pick<Db, "select">): Promise<VoteAudit> {
  const audit: VoteAudit = {
    checked: { polls: 0, questions: 0, votes: 0, leaderboards: 0, largestPoll: 0 },
    problems: {},
    notes: { pollsWithSameNames: 0, speedBonusQuestions: 0, scoredPollsWithoutLeaderboard: 0, pollsWithScoredQuestionAfterLastLeaderboard: 0 },
  };
  const report = (problem: Problem, questionId: number, count = 1) => {
    const entry = (audit.problems[problem] ??= { count: 0, questionIds: [] });
    entry.count += count;
    if (!entry.questionIds.includes(questionId) && entry.questionIds.length < 10) entry.questionIds.push(questionId);
  };

  const pollRows = await db.select({ id: polls.id, named: polls.requireParticipantName, expiresAt: polls.expiresAt }).from(polls).orderBy(polls.id);
  for (const poll of pollRows) {
    const slides = await db.select().from(questions).where(eq(questions.pollId, poll.id)).orderBy(questions.position);
    const asked = slides.filter((slide) => slide.kind === "question");
    if (asked.length === 0) continue;
    const ids = asked.map((slide) => slide.id);
    const optionRows = await db.select({ id: options.id, questionId: options.questionId }).from(options).where(inArray(options.questionId, ids)).orderBy(options.position);
    const voteRows = await db.select().from(votes).where(inArray(votes.questionId, ids)).orderBy(votes.createdAt, votes.id);
    const names = await db
      .select({ participantId: participants.participantId, name: participants.name })
      .from(participants)
      .where(and(eq(participants.pollId, poll.id)));
    const results = await loadQuestionResults(asked, db);

    audit.checked.polls++;
    audit.checked.questions += asked.length;
    audit.checked.votes += voteRows.length;
    audit.checked.largestPoll = Math.max(audit.checked.largestPoll, new Set(voteRows.map((vote) => vote.participantId)).size);
    if (new Set(names.map((row) => row.name.toLocaleLowerCase("cs"))).size < names.length) audit.notes.pollsWithSameNames++;

    const known = new Set(names.map((row) => row.participantId));
    // Po vypršení jména maže denní úklid, chybějící jméno pak nic neznamená.
    const checkNames = poll.named && poll.expiresAt > new Date();
    const scoredOf = (slide: (typeof slides)[number]) => ({
      questionType: slide.questionType as QuestionType,
      correctOptionId: slide.correctOptionId,
      correctAnswer: slide.correctAnswer,
      optionIds: optionRows.filter((option) => option.questionId === slide.id).map((option) => option.id),
    });

    for (const question of asked) {
      const scored = scoredOf(question);
      const mine = voteRows.filter((vote) => vote.questionId === question.id);
      const duplicates = mine.length - new Set(mine.map((vote) => vote.participantId)).size;
      if (duplicates > 0) report("duplicate_vote", question.id, duplicates);

      for (const vote of mine) {
        const filled = [vote.optionId, vote.answerOptionIds, vote.answerText, vote.answerValue, vote.answerPoints].filter((value) => value !== null).length;
        const parsed = parseAnswer({ questionType: scored.questionType, settings: question.settings, options: scored.optionIds.map((id) => ({ id })) }, fromAnswerColumns(vote));
        if (filled !== 1 || !parsed.ok) report("invalid_answer", question.id);
        if (checkNames && !known.has(vote.participantId)) report("vote_without_name", question.id);
        if (question.status === "prepared") report("vote_on_unopened_question", question.id);
        if (question.status === "ended" && question.timerStoppedAt && vote.createdAt.getTime() > question.timerStoppedAt.getTime() + CLOSE_TOLERANCE_MS) {
          report("vote_after_close", question.id);
        }
      }

      if (isScored(scored)) {
        const valid =
          scored.questionType === "single"
            ? scored.optionIds.includes(scored.correctOptionId!)
            : validateCorrectAnswer(scored.questionType, scored.correctAnswer, scored.optionIds.length, question.settings).ok;
        if (!valid) report("invalid_correct_answer", question.id);
        if (question.speedBonus) audit.notes.speedBonusQuestions++;
      }

      const loaded = results.get(question.id)!;
      const sum = loaded.options.reduce((total, option) => total + option.votes, 0);
      const picks = scored.questionType === "single" ? mine.length : mine.reduce((total, vote) => total + (vote.answerOptionIds?.length ?? 0), 0);
      if (loaded.respondents !== mine.length || ((scored.questionType === "single" || scored.questionType === "multiple") && sum !== picks)) {
        report("option_sum_mismatch", question.id);
      }
    }

    const boards = slides.filter((slide) => slide.kind === "leaderboard");
    const scoredAsked = asked.filter((slide) => isScored(scoredOf(slide)));
    if (scoredAsked.length > 0) {
      const lastBoard = Math.max(-1, ...boards.map((slide) => slide.position));
      if (boards.length === 0) audit.notes.scoredPollsWithoutLeaderboard++;
      else if (scoredAsked.some((slide) => slide.position > lastBoard)) audit.notes.pollsWithScoredQuestionAfterLastLeaderboard++;
    }

    const boardSlides = slides.map((slide) => ({ ...slide, ...scoredOf(slide) })) as LeaderboardSlide[];
    const boardVotes = voteRows.map((vote) => ({ participantId: vote.participantId, questionId: vote.questionId, optionId: vote.optionId, answer: fromAnswerColumns(vote) }));
    for (const board of boards) {
      audit.checked.leaderboards++;
      // Nezávislý součet: po otázkách, ne po hlasech jako computeLeaderboard.
      const expected = new Map<string, number>();
      for (const question of asked.filter((slide) => slide.position < board.position)) {
        const inOrder = boardVotes.filter((vote) => vote.questionId === question.id);
        for (const vote of inOrder) expected.set(vote.participantId, expected.get(vote.participantId) ?? 0);
        if (question.status !== "ended") continue;
        inOrder
          .filter((vote) => evaluateAnswer(scoredOf(question), vote.answer) === true)
          .forEach((vote, index) => expected.set(vote.participantId, expected.get(vote.participantId)! + question.points + (question.speedBonus ? (LIMITS.SPEED_BONUS[index] ?? 0) : 0)));
      }
      const { entries } = computeLeaderboard(boardSlides, board.position, boardVotes, (participantId) => participantId);
      if (entries.length !== expected.size || entries.some((entry) => expected.get(entry.label) !== entry.points)) report("leaderboard_mismatch", board.id);
    }
  }
  return audit;
}
