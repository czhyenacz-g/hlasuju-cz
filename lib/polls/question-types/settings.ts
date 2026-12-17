import { LIMITS } from "../limits.ts";
import type { QuestionSettings, QuestionType } from "../types.ts";

export type ResolvedSettings = {
  minSelections: number;
  maxSelections: number;
  maxLength: number;
  scaleMin: number;
  scaleMax: number;
  minLabel: string;
  maxLabel: string;
  maxPoints: number;
  numberMin: number;
  numberMax: number;
};

/** Uložené nastavení doplněné o výchozí hodnoty. Hvězdičky jsou pevně 1–5. */
export function resolveSettings(type: QuestionType, settings: QuestionSettings | null | undefined, optionCount = 0): ResolvedSettings {
  const s = settings ?? {};
  return {
    minSelections: s.minSelections ?? 1,
    maxSelections: s.maxSelections ?? optionCount,
    maxLength: s.maxLength ?? LIMITS.DEFAULT_OPEN_ANSWER_LENGTH,
    scaleMin: type === "rating" ? 1 : (s.scaleMin ?? 0),
    scaleMax: type === "rating" ? LIMITS.MAX_RATING : (s.scaleMax ?? 10),
    minLabel: s.minLabel ?? "",
    maxLabel: s.maxLabel ?? "",
    maxPoints: s.maxPoints ?? 1,
    numberMin: s.numberMin ?? 0,
    numberMax: s.numberMax ?? 100,
  };
}

/** Stejné nastavení bez ohledu na pořadí klíčů (jsonb) a vynechané výchozí hodnoty. */
export function sameSettings(type: QuestionType, optionCount: number, a: QuestionSettings | null | undefined, b: QuestionSettings | null | undefined): boolean {
  return JSON.stringify(resolveSettings(type, a, optionCount)) === JSON.stringify(resolveSettings(type, b, optionCount));
}

type SettingsResult = { ok: true; value: QuestionSettings | null } | { ok: false; error: string };

function integerBetween(raw: unknown, fallback: number, min: number, max: number): number | null {
  if (raw === undefined || raw === null) return fallback;
  return Number.isInteger(raw) && (raw as number) >= min && (raw as number) <= max ? (raw as number) : null;
}

/**
 * Ověří nastavení typu a vrátí jen pole, která k typu patří (cizí pole
 * se zahodí). Sdílí klient (editor) i server (validate.ts).
 */
export function validateSettings(type: QuestionType, raw: unknown, optionCount: number): SettingsResult {
  if (raw !== undefined && raw !== null && (typeof raw !== "object" || Array.isArray(raw))) return { ok: false, error: "neplatné nastavení otázky." };
  const s = (raw ?? {}) as Record<string, unknown>;

  switch (type) {
    case "multiple": {
      const min = integerBetween(s.minSelections, 1, 1, optionCount);
      if (min === null) return { ok: false, error: `nejmenší počet výběrů musí být 1–${optionCount}.` };
      if (s.maxSelections === undefined || s.maxSelections === null) return { ok: true, value: { minSelections: min, maxSelections: null } };
      const max = integerBetween(s.maxSelections, optionCount, 1, optionCount);
      if (max === null) return { ok: false, error: `největší počet výběrů musí být 1–${optionCount}.` };
      if (max < min) return { ok: false, error: "největší počet výběrů nesmí být menší než nejmenší." };
      return { ok: true, value: { minSelections: min, maxSelections: max } };
    }
    case "open": {
      const maxLength = integerBetween(s.maxLength, LIMITS.DEFAULT_OPEN_ANSWER_LENGTH, 1, LIMITS.MAX_OPEN_ANSWER_LENGTH);
      if (maxLength === null) return { ok: false, error: `délka odpovědi musí být 1–${LIMITS.MAX_OPEN_ANSWER_LENGTH} znaků.` };
      return { ok: true, value: { maxLength } };
    }
    case "scale": {
      const scaleMin = integerBetween(s.scaleMin, 0, 0, 1);
      const scaleMax = integerBetween(s.scaleMax, 10, 2, LIMITS.MAX_SCALE);
      if (scaleMin === null || scaleMax === null) return { ok: false, error: `škála musí začínat 0 nebo 1 a končit 2–${LIMITS.MAX_SCALE}.` };
      const labels: string[] = [];
      for (const label of [s.minLabel, s.maxLabel]) {
        if (label !== undefined && label !== null && typeof label !== "string") return { ok: false, error: "popisek škály musí být text." };
        const text = (label ?? "").replace(/\s+/g, " ").trim();
        if (text.length > LIMITS.MAX_SCALE_LABEL_LENGTH) return { ok: false, error: `popisek škály může mít nejvýš ${LIMITS.MAX_SCALE_LABEL_LENGTH} znaků.` };
        labels.push(text);
      }
      return { ok: true, value: { scaleMin, scaleMax, minLabel: labels[0], maxLabel: labels[1] } };
    }
    case "pin_on_image": {
      const maxPoints = integerBetween(s.maxPoints, 1, 1, LIMITS.MAX_PIN_POINTS);
      if (maxPoints === null) return { ok: false, error: `počet bodů musí být 1–${LIMITS.MAX_PIN_POINTS}.` };
      return { ok: true, value: { maxPoints } };
    }
    case "number": {
      const limit = LIMITS.MAX_NUMBER_ABS;
      const numberMin = integerBetween(s.numberMin, 0, -limit, limit);
      const numberMax = integerBetween(s.numberMax, 100, -limit, limit);
      if (numberMin === null || numberMax === null) return { ok: false, error: "rozmezí musí být z celých čísel (nejvýš miliarda)." };
      if (numberMin >= numberMax) return { ok: false, error: "rozmezí: „od“ musí být menší než „do“." };
      return { ok: true, value: { numberMin, numberMax } };
    }
    default:
      return { ok: true, value: null };
  }
}
