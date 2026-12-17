import type { CsvCell } from "../../csv.ts";
import type { CorrectAnswer, PinPoint, QuestionResults, QuestionSettings, QuestionType } from "../types.ts";
import { correctOptionIdsOf, describeCorrectAnswer, isScored } from "./correct.ts";
import { formatNumber } from "./catalog.ts";
import { percentOf } from "./results.ts";
import { resolveSettings } from "./settings.ts";

/** Jednotlivé odpovědi pro export (otevřené odpovědi, body). `label` jen u jmenovitého hlasování. */
export type ExportAnswer = { label: string | null; text: string | null; points: PinPoint[] | null };

export type CsvQuestion = {
  text: string;
  questionType: QuestionType;
  settings: QuestionSettings | null;
  results: QuestionResults;
  options: { id?: number; text: string; votes: number }[];
  totalVotes: number;
  correctOptionId?: number | null;
  correctAnswer?: CorrectAnswer | null;
  /** Kolik respondentů odpovědělo správně (jen otázka se správnou odpovědí). */
  correctCount?: number | null;
  answers?: ExportAnswer[];
};

/** Pro vyhodnocení správnosti z exportní otázky (ID možností v pořadí z editoru). */
export function scoredOf(question: CsvQuestion) {
  return {
    questionType: question.questionType,
    correctOptionId: question.correctOptionId ?? null,
    correctAnswer: question.correctAnswer ?? null,
    optionIds: question.options.map((option) => option.id).filter((id): id is number => id !== undefined),
  };
}

/** Tabulka jedné otázky se sloupci podle jejího typu (bez hlavičky s textem otázky). */
export function questionCsvRows(question: CsvQuestion): CsvCell[][] {
  const rows = typeRows(question);
  const scored = scoredOf(question);
  // Typy bez sloupce „Správná“ dostanou správnou odpověď pod tabulku.
  if (isScored(scored) && question.questionType !== "single" && question.questionType !== "multiple") {
    const text = (id: number) => question.options.find((option) => option.id === id)?.text;
    rows.push(["Správná odpověď", describeCorrectAnswer(scored, text)]);
  }
  if (isScored(scored) && question.correctCount != null) rows.push(["Správně odpovědělo", question.correctCount]);
  return rows;
}

function typeRows(question: CsvQuestion): CsvCell[][] {
  const correctIds = correctOptionIdsOf(scoredOf(question));
  const { results, totalVotes } = question;
  const percent = (count: number) => `${percentOf(count, totalVotes)} %`;

  switch (results.type) {
    case "single":
      return [
        ["Odpověď", "Hlasy", "Procenta", "Správná"],
        ...question.options.map((option) => [
          option.text,
          option.votes,
          percent(option.votes),
          question.correctOptionId != null && option.id === question.correctOptionId ? "ano" : "",
        ]),
        ["Respondentů", totalVotes],
      ];
    case "multiple":
      return [
        ["Odpověď", "Počet výběrů", "Procento respondentů", "Správná"],
        ...question.options.map((option) => [option.text, option.votes, percent(option.votes), option.id !== undefined && correctIds.includes(option.id) ? "ano" : ""]),
        ["Respondentů", totalVotes],
        ["Vybraných odpovědí celkem", results.selections],
      ];
    case "ranking":
      return [
        ["Umístění", "Možnost", "Body (Borda)", "Průměrné umístění", ...results.rows.map((_, index) => `Počet na ${index + 1}. místě`)],
        ...results.rows.map((row) => [row.rank, row.text, row.points, row.averagePlace === null ? "" : formatNumber(row.averagePlace), ...row.placements]),
        ["Respondentů", totalVotes],
      ];
    case "rating":
    case "scale": {
      const settings = resolveSettings(question.questionType, question.settings);
      const note = (value: number) => (results.type === "rating" ? "" : value === settings.scaleMin ? settings.minLabel : value === settings.scaleMax ? settings.maxLabel : "");
      return [
        [results.type === "rating" ? "Hvězdičky" : "Hodnota", "Popisek", "Počet", "Procenta"],
        ...results.distribution.map((row) => [row.value, note(row.value), row.count, percent(row.count)]),
        ["Průměr", "", results.average === null ? "" : formatNumber(results.average)],
        ["Medián", "", results.median === null ? "" : formatNumber(results.median)],
        ["Respondentů", "", totalVotes],
      ];
    }
    case "number":
      return [
        ["Od", "Do", "Počet", "Procenta"],
        ...results.bins.map((bin) => [bin.from, bin.to, bin.count, percent(bin.count)]),
        ["Průměr", "", results.average === null ? "" : formatNumber(results.average)],
        ["Medián", "", results.median === null ? "" : formatNumber(results.median)],
        ["Respondentů", "", totalVotes],
      ];
    case "open": {
      const answers = question.answers ?? [];
      const named = answers.some((answer) => answer.label !== null);
      return [
        ["Číslo", ...(named ? ["Účastník"] : []), "Odpověď"],
        ...answers.map((answer, index) => [index + 1, ...(named ? [answer.label ?? ""] : []), answer.text ?? ""]),
      ];
    }
    case "pin_on_image": {
      const answers = question.answers ?? [];
      const named = answers.some((answer) => answer.label !== null);
      return [
        // X a Y: 0 = levý/horní okraj obrázku, 1 = pravý/dolní.
        ["Respondent", ...(named ? ["Účastník"] : []), "Bod", "X (0–1)", "Y (0–1)"],
        ...answers.flatMap((answer, index) =>
          (answer.points ?? []).map((point, pointIndex) => [
            index + 1,
            ...(named ? [answer.label ?? ""] : []),
            pointIndex + 1,
            formatNumber(point.x, 5),
            formatNumber(point.y, 5),
          ])
        ),
      ];
    }
  }
}
