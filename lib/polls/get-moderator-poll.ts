import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { participants, polls, questions, votes } from "../../db/schema.ts";
import { closeIfPastDeadline } from "./end-poll.ts";
import { computeLeaderboard, isVoteCorrect, type LeaderboardSlide } from "./leaderboard.ts";
import { fromAnswerColumns } from "./question-types/answers.ts";
import { isScored } from "./question-types/correct.ts";
import { LIMITS } from "./limits.ts";
import { questionMediaColumns, timerColumns, toBackgroundImage, toQuestionImages, toQuestionLink, toTimer } from "./question-media.ts";
import { loadQuestionResults, questionTypeColumns } from "./question-types/load-results.ts";
import { isEmailConfigured } from "../email/send-email.ts";
import { maskEmail, RESULTS_EMAIL_MAX_SENDS } from "./send-results-email.ts";
import type { ModeratorPollView, ModeratorQuestionView } from "./types.ts";

/**
 * `null` = token neplatný NEBO poll vypršel. Vote počty se počítají
 * živě (COUNT ... GROUP BY), žádný denormalizovaný sloupec — pro
 * očekávaný rozsah (prezentace/školení, desítky až stovky hlasů) je to
 * nejjednodušší a nejspolehlivější řešení (žádné riziko rozjetí cache).
 */
export async function getModeratorPoll(moderatorToken: string): Promise<ModeratorPollView | null> {
  const db = getDb();

  const [poll] = await db
    .select({
      id: polls.id,
      title: polls.title,
      publicCode: polls.publicCode,
      status: polls.status,
      activeQuestionId: polls.activeQuestionId,
      email: polls.email,
      requireParticipantName: polls.requireParticipantName,
      mode: polls.mode,
      closesAt: polls.closesAt,
      resultsEmailSentAt: polls.resultsEmailSentAt,
      resultsEmailCount: polls.resultsEmailCount,
      backgroundImageUrl: polls.backgroundImageUrl,
      backgroundImageWidth: polls.backgroundImageWidth,
      backgroundImageHeight: polls.backgroundImageHeight,
    })
    .from(polls)
    .where(and(eq(polls.moderatorToken, moderatorToken), gt(polls.expiresAt, new Date())))
    .limit(1);

  if (!poll) return null;
  if (await closeIfPastDeadline(poll)) return getModeratorPoll(moderatorToken);

  const questionRows = await db
    .select({
      id: questions.id,
      text: questions.text,
      position: questions.position,
      status: questions.status,
      correctOptionId: questions.correctOptionId,
      kind: questions.kind,
      body: questions.body,
      resultsQuestionId: questions.resultsQuestionId,
      points: questions.points,
      speedBonus: questions.speedBonus,
      showTimer: questions.showTimer,
      textCenter: questions.textCenter,
      ...questionTypeColumns,
      ...timerColumns,
      ...questionMediaColumns,
    })
    .from(questions)
    .where(eq(questions.pollId, poll.id))
    .orderBy(questions.position);

  const resultsByQuestion = await loadQuestionResults(questionRows);

  // Pořadí možností (seřazení, více možností) pro vyhodnocení správnosti.
  const optionIdsByQuestion = new Map<number, number[]>();
  for (const [questionId, loaded] of resultsByQuestion) optionIdsByQuestion.set(questionId, loaded.options.map((option) => option.id));
  const slides: LeaderboardSlide[] = questionRows.map((q) => ({
    id: q.id,
    kind: q.kind as ModeratorQuestionView["kind"],
    position: q.position,
    status: q.status as ModeratorQuestionView["status"],
    correctOptionId: q.correctOptionId,
    points: q.points,
    speedBonus: q.speedBonus,
    questionType: q.questionType as ModeratorQuestionView["questionType"],
    correctAnswer: q.correctAnswer,
    optionIds: optionIdsByQuestion.get(q.id) ?? [],
  }));
  const { leaderboardFor, fastestFor, correctCountFor } = await loadLeaderboards(poll.id, poll.requireParticipantName, slides);

  const questionViews: ModeratorQuestionView[] = questionRows.map((q) => {
    const loaded = resultsByQuestion.get(q.id)!;
    return {
      id: q.id,
      kind: q.kind as ModeratorQuestionView["kind"],
      questionType: q.questionType as ModeratorQuestionView["questionType"],
      settings: q.settings,
      results: loaded.results,
      text: q.text,
      body: q.body,
      resultsQuestionId: q.resultsQuestionId,
      points: q.points,
      speedBonus: q.speedBonus,
      showTimer: q.showTimer,
      textCenter: q.textCenter,
      // Jen právě promítaný slajd se zapnutým „Zobrazovat čas“.
      timer: q.showTimer && poll.activeQuestionId === q.id ? toTimer(q) : null,
      leaderboard: q.kind === "leaderboard" ? leaderboardFor(q.position) : null,
      fastest: q.speedBonus && q.status === "ended" ? fastestFor(q.id) : null,
      position: q.position,
      status: q.status as ModeratorQuestionView["status"],
      images: toQuestionImages(q),
      link: toQuestionLink(q),
      options: loaded.options,
      correctOptionId: q.correctOptionId,
      correctAnswer: q.correctAnswer,
      correctCount: correctCountFor(q.id),
      totalVotes: loaded.respondents,
    };
  });

  const [{ uniqueParticipants }] = await db
    .select({ uniqueParticipants: sql<number>`count(distinct ${votes.participantId})`.mapWith(Number) })
    .from(votes)
    .innerJoin(questions, eq(votes.questionId, questions.id))
    .where(eq(questions.pollId, poll.id));

  const registeredParticipants = poll.requireParticipantName
    ? (
        await db
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(participants)
          .where(eq(participants.pollId, poll.id))
      )[0].count
    : null;

  return {
    title: poll.title,
    publicCode: poll.publicCode,
    requireParticipantName: poll.requireParticipantName,
    mode: poll.mode as ModeratorPollView["mode"],
    pollStatus: poll.status as ModeratorPollView["pollStatus"],
    closesAt: poll.closesAt?.toISOString() ?? null,
    activeQuestionId: poll.activeQuestionId,
    backgroundImage: toBackgroundImage(poll),
    questions: questionViews,
    totalVotes: questionViews.reduce((sum, q) => sum + q.totalVotes, 0),
    uniqueParticipants,
    registeredParticipants,
    // Jen maskovaná adresa — moderátorský odkaz se sdílí s kolegy a
    // celou adresu z něj nikdo nemá vyčíst.
    resultsEmail: {
      to: poll.email ? maskEmail(poll.email) : null,
      configured: isEmailConfigured(),
      lastSentAt: poll.resultsEmailSentAt?.toISOString() ?? null,
      remaining: Math.max(0, RESULTS_EMAIL_MAX_SENDS - poll.resultsEmailCount),
    },
  };
}

/**
 * Žebříčky slajdů „leaderboard“ — počítá se jen, když prezentace nějaký
 * má. Štítky jako v detailu odpovědí: jméno (u shodných jmen „Anna (2)“),
 * jinak „Anonymní účastník N“ podle pořadí prvního hlasu.
 */
async function loadLeaderboards(pollId: number, named: boolean, slides: LeaderboardSlide[]) {
  const scored = slides.filter((slide) => slide.kind === "question" && isScored({ questionType: slide.questionType ?? "single", correctOptionId: slide.correctOptionId, correctAnswer: slide.correctAnswer ?? null }));
  // Hlasy se načtou jen kvůli žebříčku, bonusu nebo počtu správných odpovědí.
  const needed = scored.length > 0 || slides.some((slide) => slide.kind === "leaderboard");
  if (!needed) return { leaderboardFor: () => null, fastestFor: () => null, correctCountFor: () => null };
  const db = getDb();

  const rawVotes = await db
    .select({
      participantId: votes.participantId,
      questionId: votes.questionId,
      optionId: votes.optionId,
      answerOptionIds: votes.answerOptionIds,
      answerText: votes.answerText,
      answerValue: votes.answerValue,
      answerPoints: votes.answerPoints,
      createdAt: votes.createdAt,
    })
    .from(votes)
    .innerJoin(questions, eq(votes.questionId, questions.id))
    .where(eq(questions.pollId, pollId))
    // Pořadí zápisu na serveru — určuje bonus za rychlost (leaderboard.ts).
    .orderBy(votes.createdAt, votes.id);
  const voteRows = rawVotes.map((row) => ({ participantId: row.participantId, questionId: row.questionId, optionId: row.optionId, answer: fromAnswerColumns(row) }));
  const slideById = new Map(slides.map((slide) => [slide.id, slide]));
  const correctVotes = new Map<number, typeof voteRows>();
  for (const slide of scored) correctVotes.set(slide.id, []);
  for (const vote of voteRows) {
    const slide = slideById.get(vote.questionId);
    if (slide && correctVotes.has(slide.id) && isVoteCorrect(slide, vote)) correctVotes.get(slide.id)!.push(vote);
  }
  const nameRows = named
    ? await db
        .select({ participantId: participants.participantId, name: participants.name })
        .from(participants)
        .where(eq(participants.pollId, pollId))
        .orderBy(participants.createdAt, participants.participantId)
    : [];

  const order = new Map<string, number>();
  for (const row of voteRows) if (!order.has(row.participantId)) order.set(row.participantId, order.size + 1);
  const names = new Map(nameRows.map((row) => [row.participantId, row.name]));
  const sameName = new Map<string, string[]>();
  for (const [participantId, name] of names) {
    const key = name.toLocaleLowerCase("cs");
    sameName.set(key, [...(sameName.get(key) ?? []), participantId]);
  }
  const labelFor = (participantId: string) => {
    const name = names.get(participantId);
    if (!name) return `Anonymní účastník ${order.get(participantId) ?? order.size + 1}`;
    const group = sameName.get(name.toLocaleLowerCase("cs")) ?? [];
    return group.length > 1 ? `${name} (${group.indexOf(participantId) + 1})` : name;
  };

  return {
    leaderboardFor: (position: number) => computeLeaderboard(slides, position, voteRows, labelFor, [...names.keys()]),
    // Kdo dostal bonus za rychlost (pro slajd výsledků a konzoli).
    correctCountFor: (questionId: number) => correctVotes.get(questionId)?.length ?? null,
    fastestFor: (questionId: number) =>
      (correctVotes.get(questionId) ?? [])
        .slice(0, LIMITS.SPEED_BONUS.length)
        .map((vote, index) => ({ label: labelFor(vote.participantId), bonus: LIMITS.SPEED_BONUS[index] })),
  };
}
