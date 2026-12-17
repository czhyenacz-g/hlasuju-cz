import { LIMITS } from "./limits.ts";
import { evaluateAnswer, isScored } from "./question-types/correct.ts";
import type { Answer, CorrectAnswer, LeaderboardEntry, LeaderboardView, QuestionStatus, QuestionType, SlideKind } from "./types.ts";

export type LeaderboardSlide = {
  id: number;
  kind: SlideKind;
  position: number;
  status: QuestionStatus;
  correctOptionId: number | null;
  points: number;
  speedBonus: boolean;
  /** Výchozí "single" (jen correctOptionId). */
  questionType?: QuestionType;
  correctAnswer?: CorrectAnswer | null;
  /** ID možností v pořadí z editoru (seřazení, více možností). */
  optionIds?: number[];
};
/** `answer` = celá odpověď; bez ní se bere `optionId` (jedna možnost). */
export type LeaderboardVote = { participantId: string; questionId: number; optionId: number | null; answer?: Answer | null };

function scoring(slide: LeaderboardSlide) {
  return { questionType: slide.questionType ?? "single", correctOptionId: slide.correctOptionId, correctAnswer: slide.correctAnswer ?? null, optionIds: slide.optionIds ?? [] };
}

/** Je hlas správně? (null = otázka se nehodnotí) */
export function isVoteCorrect(slide: LeaderboardSlide, vote: LeaderboardVote): boolean | null {
  const answer = vote.answer !== undefined ? vote.answer : vote.optionId !== null ? { optionId: vote.optionId } : null;
  return evaluateAnswer(scoring(slide), answer);
}

/**
 * Pořadí účastníků pro slajd žebříčku (čistá funkce, autoritativní výpočet
 * na serveru — viz get-moderator-poll.ts).
 *
 * - Bodované otázky = otázky se správnou odpovědí PŘED slajdem žebříčku
 *   (podle pořadí v prezentaci). Pozdější otázky se do dřívějšího žebříčku
 *   nikdy nepromítnou, ani když se prezentující vrátí zpět.
 * - Započítají se jen otázky uzavřené v tomto běhu (status "ended");
 *   otevřená nebo neodehraná otázka zatím 0 bodů.
 * - Správně = body otázky, jinak 0. Žádné záporné body. Hlas je jeden na
 *   otázku a účastníka (unique index), takže se nic nepřičte dvakrát.
 * - Bonus za rychlost (speedBonus): první tři SPRÁVNÉ odpovědi dostanou
 *   navíc LIMITS.SPEED_BONUS (+3/+2/+1). Pořadí = pořadí hlasů v `votes`,
 *   které musí přijít seřazené podle času zápisu na serveru (created_at, id)
 *   — hodiny telefonu do toho nevstupují.
 * - Účastníci: všichni, kdo hlasovali u některé otázky před žebříčkem,
 *   a u jmenovitého hlasování i ti, kdo zadali jméno. Shodné body = shodné
 *   umístění („1, 2, 2, 4“).
 */
export function computeLeaderboard(
  slides: LeaderboardSlide[],
  leaderboardPosition: number,
  votes: LeaderboardVote[],
  labelFor: (participantId: string) => string,
  registered: string[] = []
): LeaderboardView {
  const before = slides.filter((slide) => slide.kind === "question" && slide.position < leaderboardPosition);
  const scoredAll = before.filter((slide) => isScored(scoring(slide)));
  const scored = new Map(scoredAll.filter((slide) => slide.status === "ended").map((slide) => [slide.id, slide]));
  const beforeIds = new Set(before.map((slide) => slide.id));

  const totals = new Map<string, number>();
  for (const participantId of registered) totals.set(participantId, 0);
  const correctSoFar = new Map<number, number>();
  for (const vote of votes) {
    if (!beforeIds.has(vote.questionId)) continue;
    const question = scored.get(vote.questionId);
    let gained = 0;
    if (question && isVoteCorrect(question, vote)) {
      const order = correctSoFar.get(question.id) ?? 0;
      correctSoFar.set(question.id, order + 1);
      gained = question.points + (question.speedBonus ? (LIMITS.SPEED_BONUS[order] ?? 0) : 0);
    }
    totals.set(vote.participantId, (totals.get(vote.participantId) ?? 0) + gained);
  }

  const rows = [...totals.entries()]
    .map(([participantId, points]) => ({ label: labelFor(participantId), points }))
    .sort((a, b) => b.points - a.points || a.label.localeCompare(b.label, "cs"));

  const entries: LeaderboardEntry[] = rows.map((row) => {
    // Soutěžní pořadí: stejné body = stejné místo, další místo se přeskočí.
    const firstWithSamePoints = rows.findIndex((other) => other.points === row.points);
    const tied = rows.filter((other) => other.points === row.points).length > 1;
    return { rank: firstWithSamePoints + 1, tied, label: row.label, points: row.points };
  });

  return {
    entries,
    scoredQuestions: scored.size,
    scoredQuestionsTotal: scoredAll.length,
    maxPoints: [...scored.values()].reduce((sum, slide) => sum + maxQuestionPoints(slide), 0),
  };
}

/** Nejvíc bodů, které jde za otázku získat (základ + bonus pro nejrychlejšího). */
export function maxQuestionPoints(question: { points: number; speedBonus: boolean }): number {
  return question.points + (question.speedBonus ? LIMITS.SPEED_BONUS[0] : 0);
}
