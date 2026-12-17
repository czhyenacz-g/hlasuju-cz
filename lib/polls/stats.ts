import type { ModeratorQuestionView } from "./types.ts";

/** Podíl správných odpovědí v % (null = otázka nemá správnou odpověď nebo nemá hlasy). */
export function questionSuccess(question: ModeratorQuestionView): number | null {
  if (question.status !== "ended" || question.correctCount === null || question.totalVotes === 0) return null;
  return Math.round((question.correctCount / question.totalVotes) * 100);
}

/**
 * Celková úspěšnost = správné odpovědi / všechny odpovědi u UKONČENÝCH
 * otázek se správnou odpovědí (všechny typy). `null` = hlasování nemá
 * žádnou takovou otázku (pak se údaj vůbec nezobrazuje).
 */
export function overallSuccess(questions: ModeratorQuestionView[]): { percent: number | null } | null {
  const quiz = questions.filter((question) => question.status === "ended" && question.correctCount !== null);
  if (quiz.length === 0) return null;
  const total = quiz.reduce((sum, question) => sum + question.totalVotes, 0);
  const correct = quiz.reduce((sum, question) => sum + (question.correctCount ?? 0), 0);
  return { percent: total > 0 ? Math.round((correct / total) * 100) : null };
}
