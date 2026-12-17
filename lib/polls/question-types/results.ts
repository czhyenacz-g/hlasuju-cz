import type { QuestionResults, QuestionSettings, QuestionType, RankingRow } from "../types.ts";
import { LIMITS } from "../limits.ts";
import { resolveSettings } from "./settings.ts";

// Čisté výpočty výsledků nad počty z databáze (load-results.ts).

export type PlacementCount = { optionId: number; place: number; count: number };

/**
 * Seřazení preferencí metodou Borda: při N možnostech dostane 1. místo
 * N−1 bodů, 2. místo N−2, … poslední 0. Shodné body = shodné umístění,
 * další místo se přeskočí. V rámci shody zůstává pořadí zadané autorem.
 */
export function computeRanking(options: { id: number; text: string }[], counts: PlacementCount[]): RankingRow[] {
  const size = options.length;
  const rows = options.map((option) => {
    const placements = new Array<number>(size).fill(0);
    for (const row of counts) if (row.optionId === option.id && row.place >= 1 && row.place <= size) placements[row.place - 1] += row.count;
    const respondents = placements.reduce((sum, count) => sum + count, 0);
    return {
      optionId: option.id,
      text: option.text,
      points: placements.reduce((sum, count, index) => sum + count * (size - 1 - index), 0),
      averagePlace: respondents ? placements.reduce((sum, count, index) => sum + count * (index + 1), 0) / respondents : null,
      firstPlaces: placements[0] ?? 0,
      placements,
    };
  });
  return rows
    .sort((a, b) => b.points - a.points)
    .map((row, _index, sorted) => ({
      ...row,
      rank: sorted.findIndex((other) => other.points === row.points) + 1,
      tied: sorted.filter((other) => other.points === row.points).length > 1,
    }));
}

/** Průměr, medián a rozložení číselných odpovědí (hvězdičky, škála) včetně hodnot bez hlasů. */
export function computeNumeric(counts: { value: number; count: number }[], min: number, max: number) {
  const distribution = Array.from({ length: max - min + 1 }, (_, index) => ({
    value: min + index,
    count: counts.filter((row) => row.value === min + index).reduce((sum, row) => sum + row.count, 0),
  }));
  const total = distribution.reduce((sum, row) => sum + row.count, 0);
  if (total === 0) return { average: null, median: null, distribution };

  // Hodnota na k-té pozici (od nuly) seřazených odpovědí.
  const at = (position: number) => {
    let seen = 0;
    for (const row of distribution) {
      seen += row.count;
      if (position < seen) return row.value;
    }
    return max;
  };
  return {
    average: distribution.reduce((sum, row) => sum + row.value * row.count, 0) / total,
    median: (at(Math.floor((total - 1) / 2)) + at(Math.floor(total / 2))) / 2,
    distribution,
  };
}

/**
 * Číslo z rozmezí: průměr, medián a sloupce rozložení. Rozmezí může být
 * velké (až miliardy) — sloupců je nejvýš NUMBER_BINS, každý pokrývá
 * stejně širokou část rozmezí (u malého rozmezí jedna hodnota = sloupec).
 */
export function computeNumberResults(counts: { value: number; count: number }[], min: number, max: number, maxBins: number) {
  const span = max - min + 1;
  const width = Math.max(1, Math.ceil(span / maxBins));
  const binCount = Math.ceil(span / width);
  const bins = Array.from({ length: binCount }, (_, index) => ({ from: min + index * width, to: Math.min(max, min + (index + 1) * width - 1), count: 0 }));
  const sorted = counts.filter((row) => row.count > 0).sort((a, b) => a.value - b.value);
  let total = 0;
  for (const row of sorted) {
    const index = Math.min(binCount - 1, Math.max(0, Math.floor((row.value - min) / width)));
    bins[index].count += row.count;
    total += row.count;
  }
  if (total === 0) return { average: null, median: null, bins };
  const at = (position: number) => {
    let seen = 0;
    for (const row of sorted) {
      seen += row.count;
      if (position < seen) return row.value;
    }
    return sorted[sorted.length - 1].value;
  };
  return {
    average: sorted.reduce((sum, row) => sum + row.value * row.count, 0) / total,
    median: (at(Math.floor((total - 1) / 2)) + at(Math.floor(total / 2))) / 2,
    bins,
  };
}

/** Celá procenta z počtu respondentů (u více možností může součet přesáhnout 100). */
export function percentOf(count: number, respondents: number): number {
  return respondents > 0 ? Math.round((count / respondents) * 100) : 0;
}

/** Nejúspěšnější možnosti (při shodě víc); prázdné bez hlasů nebo když jsou všechny stejné. */
export function leadingOptionIds(options: { id: number; votes: number }[]): number[] {
  const top = Math.max(0, ...options.map((option) => option.votes));
  const leaders = options.filter((option) => option.votes === top);
  return top === 0 || leaders.length === options.length ? [] : leaders.map((option) => option.id);
}

export type RawTally = {
  /** optionId + pořadí v odpovědi (multiple, ranking). */
  placements: PlacementCount[];
  values: { value: number; count: number }[];
  points: number;
};

export const EMPTY_TALLY: RawTally = { placements: [], values: [], points: 0 };

export function buildResults(
  question: { questionType: QuestionType; settings: QuestionSettings | null },
  options: { id: number; text: string; votes: number }[],
  tally: RawTally
): QuestionResults {
  const type = question.questionType;
  switch (type) {
    case "single":
    case "multiple":
      return { type, selections: options.reduce((sum, option) => sum + option.votes, 0) };
    case "ranking":
      return { type, rows: computeRanking(options, tally.placements) };
    case "rating":
    case "scale": {
      const { scaleMin, scaleMax } = resolveSettings(type, question.settings);
      return { type, ...computeNumeric(tally.values, scaleMin, scaleMax) };
    }
    case "open":
      return { type };
    case "pin_on_image":
      return { type, totalPoints: tally.points };
    case "number": {
      const { numberMin, numberMax } = resolveSettings(type, question.settings);
      return { type, ...computeNumberResults(tally.values, numberMin, numberMax, LIMITS.NUMBER_BINS) };
    }
  }
}
