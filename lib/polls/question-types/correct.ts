import type { Answer, CorrectAnswer, CorrectArea, QuestionSettings, QuestionType } from "../types.ts";
import { formatNumber } from "./catalog.ts";
import { resolveSettings } from "./settings.ts";

/**
 * Správné odpovědi všech typů na jednom místě: ověření vstupu z editoru,
 * vyhodnocení odpovědi (žebříček, úspěšnost, účastník) a popis pro lidi.
 * Čistý modul — sdílí server i prohlížeč.
 *
 * „Jedna možnost“ má dál vlastní sloupec correct_option_id (historická
 * data); ostatní typy ukládají CorrectAnswer do correct_answer.
 */

/** Typy, u kterých jde nastavit správnou odpověď. */
export function canHaveCorrectAnswer(type: QuestionType): boolean {
  return type === "single" || type === "multiple" || type === "ranking" || type === "pin_on_image" || type === "number";
}

export type ScoredQuestion = {
  questionType: QuestionType;
  correctOptionId: number | null;
  correctAnswer: CorrectAnswer | null;
  /** ID možností v pořadí z editoru (options.position). */
  optionIds: number[];
};

type CorrectResult = { ok: true; value: CorrectAnswer | null } | { ok: false; error: string };

function inUnit(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function round(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

/**
 * Ověří správnou odpověď z editoru pro daný typ. Cizí tvar se odmítne,
 * null/undefined = bez správné odpovědi.
 */
export function validateCorrectAnswer(type: QuestionType, raw: unknown, optionCount: number, settings: QuestionSettings | null): CorrectResult {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "neplatná správná odpověď." };
  const input = raw as Record<string, unknown>;
  const s = resolveSettings(type, settings, optionCount);

  switch (type) {
    case "multiple": {
      const indexes = input.optionIndexes;
      if (!Array.isArray(indexes) || indexes.length === 0) return { ok: false, error: "označte aspoň jednu správnou odpověď." };
      if (!indexes.every((index) => Number.isInteger(index) && index >= 0 && index < optionCount) || new Set(indexes).size !== indexes.length) {
        return { ok: false, error: "neplatná správná odpověď." };
      }
      if (indexes.length < s.minSelections || indexes.length > s.maxSelections) {
        return { ok: false, error: `počet správných odpovědí (${indexes.length}) musí jít vybrat — upravte „Nejméně / Nejvýš vybrat“.` };
      }
      return { ok: true, value: { optionIndexes: [...(indexes as number[])].sort((a, b) => a - b) } };
    }
    case "ranking":
      return input.ranking === true ? { ok: true, value: { ranking: true } } : { ok: false, error: "neplatná správná odpověď." };
    case "pin_on_image": {
      const area = input.area as Record<string, unknown> | undefined;
      if (!area || typeof area !== "object") return { ok: false, error: "neplatná správná oblast." };
      const { x, y, width, height } = area;
      if (!inUnit(x) || !inUnit(y) || !inUnit(width) || !inUnit(height) || width <= 0 || height <= 0 || x + width > 1.00001 || y + height > 1.00001) {
        return { ok: false, error: "neplatná správná oblast." };
      }
      if (s.maxPoints !== 1) return { ok: false, error: "správnou oblast lze nastavit jen u otázky s jedním bodem." };
      return { ok: true, value: { area: { x: round(x), y: round(y), width: round(width), height: round(height) } } };
    }
    case "number": {
      const { min, max } = input;
      if (!Number.isInteger(min) || !Number.isInteger(max)) return { ok: false, error: "správný interval musí být z celých čísel." };
      if ((min as number) > (max as number)) return { ok: false, error: "správný interval: „od“ nesmí být větší než „do“." };
      if ((min as number) < s.numberMin || (max as number) > s.numberMax) {
        return { ok: false, error: `správný interval musí ležet v rozmezí ${s.numberMin}–${s.numberMax}.` };
      }
      return { ok: true, value: { min: min as number, max: max as number } };
    }
    default:
      return { ok: false, error: "tento typ otázky nemá správnou odpověď." };
  }
}

/** Má otázka správnou odpověď (boduje se)? */
export function isScored(question: Pick<ScoredQuestion, "questionType" | "correctOptionId" | "correctAnswer">): boolean {
  if (question.questionType === "single") return question.correctOptionId !== null;
  return question.correctAnswer !== null && canHaveCorrectAnswer(question.questionType);
}

/** Správné možnosti (jedna / více možností) — pro ✓ u pruhů a vyhodnocení. */
export function correctOptionIdsOf(question: ScoredQuestion): number[] {
  if (question.questionType === "single") return question.correctOptionId === null ? [] : [question.correctOptionId];
  if (question.questionType === "multiple" && question.correctAnswer && "optionIndexes" in question.correctAnswer) {
    return question.correctAnswer.optionIndexes.map((index) => question.optionIds[index]).filter((id): id is number => id !== undefined);
  }
  return [];
}

export function correctAreaOf(answer: CorrectAnswer | null): CorrectArea | null {
  return answer && "area" in answer ? answer.area : null;
}

export function correctRangeOf(answer: CorrectAnswer | null): { min: number; max: number } | null {
  return answer && "min" in answer ? answer : null;
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Je odpověď správně? `null` = otázka se nehodnotí (nemá správnou odpověď).
 * Více možností: přesná shoda (všechny správné a žádná navíc). Seřazení:
 * celé pořadí. Bod: (jediný) bod uvnitř obdélníku. Číslo: v intervalu včetně mezí.
 */
export function evaluateAnswer(question: ScoredQuestion, answer: Answer | null): boolean | null {
  if (!isScored(question)) return null;
  if (!answer) return false;
  const correct = question.correctAnswer;
  switch (question.questionType) {
    case "single":
      return "optionId" in answer && answer.optionId === question.correctOptionId;
    case "multiple": {
      if (!("optionIds" in answer)) return false;
      const expected = [...correctOptionIdsOf(question)].sort((a, b) => a - b);
      return expected.length > 0 && sameIds([...answer.optionIds].sort((a, b) => a - b), expected);
    }
    case "ranking":
      return "optionIds" in answer && sameIds(answer.optionIds, question.optionIds);
    case "pin_on_image": {
      const area = correctAreaOf(correct);
      if (!area || !("points" in answer) || answer.points.length === 0) return false;
      // Okraj obdélníku počítáme dovnitř (malá tolerance kvůli zaokrouhlení).
      const e = 1e-6;
      return answer.points.every((p) => p.x >= area.x - e && p.x <= area.x + area.width + e && p.y >= area.y - e && p.y <= area.y + area.height + e);
    }
    case "number": {
      const range = correctRangeOf(correct);
      return Boolean(range) && "value" in answer && answer.value >= range!.min && answer.value <= range!.max;
    }
    default:
      return null;
  }
}

/** Správná odpověď jako text (e-mail, CSV, účastník). Prázdné = bez správné odpovědi. */
export function describeCorrectAnswer(question: ScoredQuestion, optionText: (id: number) => string | undefined): string {
  if (!isScored(question)) return "";
  switch (question.questionType) {
    case "single":
    case "multiple":
      return correctOptionIdsOf(question)
        .map((id) => optionText(id) ?? "")
        .join(" | ");
    case "ranking":
      return question.optionIds.map((id, index) => `${index + 1}. ${optionText(id) ?? ""}`).join(" | ");
    case "pin_on_image":
      return "vyznačená oblast v obrázku";
    case "number": {
      const range = correctRangeOf(question.correctAnswer);
      if (!range) return "";
      return range.min === range.max ? formatNumber(range.min) : `${formatNumber(range.min)}–${formatNumber(range.max)}`;
    }
    default:
      return "";
  }
}
