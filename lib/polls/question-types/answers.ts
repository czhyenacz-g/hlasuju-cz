import type { Answer, PinPoint, QuestionSettings, QuestionType } from "../types.ts";
import { formatNumber, plural } from "./catalog.ts";
import { resolveSettings } from "./settings.ts";

export type AnswerQuestion = { questionType: QuestionType; settings: QuestionSettings | null; options: { id: number }[] };
export type ParseAnswerResult = { ok: true; answer: Answer } | { ok: false; error: string };

const fail = (error: string): ParseAnswerResult => ({ ok: false, error });

/** Přesnost uložených souřadnic: 5 míst = zlomek pixelu i na 4K plátně. */
function roundCoordinate(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

function parseOptionIds(raw: unknown, options: { id: number }[]): number[] | null {
  if (!Array.isArray(raw) || raw.length > options.length) return null;
  const known = new Set(options.map((option) => option.id));
  return raw.every((id) => known.has(id)) && new Set(raw).size === raw.length ? (raw as number[]) : null;
}

/**
 * Ověří odpověď podle typu otázky. Stejná funkce na klientovi (tlačítko
 * Odeslat) i na serveru (cast-vote.ts) — server klientovi nikdy nevěří.
 * Text otevřené odpovědi se nekrátí: moc dlouhý se odmítne.
 */
export function parseAnswer(question: AnswerQuestion, raw: unknown): ParseAnswerResult {
  if (typeof raw !== "object" || raw === null) return fail("Neplatná odpověď.");
  const input = raw as Record<string, unknown>;
  const { options, questionType } = question;
  const settings = resolveSettings(questionType, question.settings, options.length);

  switch (questionType) {
    case "single":
      return options.some((option) => option.id === input.optionId) ? { ok: true, answer: { optionId: input.optionId as number } } : fail("Neplatná odpověď.");

    case "multiple": {
      const optionIds = parseOptionIds(input.optionIds, options);
      if (!optionIds) return fail("Neplatná odpověď.");
      if (optionIds.length < settings.minSelections) {
        return fail(`Vyberte aspoň ${settings.minSelections} ${plural(settings.minSelections, "možnost", "možnosti", "možností")}.`);
      }
      if (optionIds.length > settings.maxSelections) {
        return fail(`Vyberte nejvýš ${settings.maxSelections} ${plural(settings.maxSelections, "možnost", "možnosti", "možností")}.`);
      }
      return { ok: true, answer: { optionIds } };
    }

    case "ranking": {
      const optionIds = parseOptionIds(input.optionIds, options);
      return optionIds && optionIds.length === options.length ? { ok: true, answer: { optionIds } } : fail("Seřaďte všechny možnosti.");
    }

    case "open": {
      if (typeof input.text !== "string") return fail("Neplatná odpověď.");
      // Jen sjednocení konců řádků a odstranění neviditelných řídicích znaků
      // (NUL Postgres neuloží); znění, odstavce i zalomení zůstávají.
      const text = input.text
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
        .trim();
      if (!text) return fail("Napište odpověď.");
      if (text.length > settings.maxLength) return fail(`Odpověď může mít nejvýš ${settings.maxLength} znaků.`);
      return { ok: true, answer: { text } };
    }

    case "rating":
    case "scale": {
      const value = input.value;
      if (!Number.isInteger(value) || (value as number) < settings.scaleMin || (value as number) > settings.scaleMax) {
        return fail(`Vyberte hodnotu ${settings.scaleMin}–${settings.scaleMax}.`);
      }
      return { ok: true, answer: { value: value as number } };
    }

    case "number": {
      const value = input.value;
      if (!Number.isInteger(value) || (value as number) < settings.numberMin || (value as number) > settings.numberMax) {
        return fail(`Zadejte celé číslo od ${settings.numberMin} do ${settings.numberMax}.`);
      }
      return { ok: true, answer: { value: value as number } };
    }

    case "pin_on_image": {
      if (!Array.isArray(input.points) || input.points.length === 0) return fail("Označte místo v obrázku.");
      if (input.points.length > settings.maxPoints) {
        return fail(`Označte nejvýš ${settings.maxPoints} ${plural(settings.maxPoints, "bod", "body", "bodů")}.`);
      }
      const points: PinPoint[] = [];
      for (const rawPoint of input.points) {
        const { x, y } = (rawPoint ?? {}) as Record<string, unknown>;
        // Rozsah kontroluje i Infinity; NaN neprojde porovnáním.
        if (typeof x !== "number" || typeof y !== "number" || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return fail("Neplatné souřadnice bodu.");
        points.push({ x: roundCoordinate(x), y: roundCoordinate(y) });
      }
      return { ok: true, answer: { points } };
    }
  }
}

export type AnswerColumns = {
  optionId: number | null;
  answerOptionIds: number[] | null;
  answerText: string | null;
  answerValue: number | null;
  answerPoints: PinPoint[] | null;
};

/** Odpověď → sloupce tabulky votes (vyplněný je vždy právě jeden). */
export function toAnswerColumns(answer: Answer): AnswerColumns {
  return {
    optionId: "optionId" in answer ? answer.optionId : null,
    answerOptionIds: "optionIds" in answer ? answer.optionIds : null,
    answerText: "text" in answer ? answer.text : null,
    answerValue: "value" in answer ? answer.value : null,
    answerPoints: "points" in answer ? answer.points : null,
  };
}

export function fromAnswerColumns(row: AnswerColumns): Answer | null {
  if (row.optionId !== null) return { optionId: row.optionId };
  if (row.answerOptionIds) return { optionIds: row.answerOptionIds };
  if (row.answerText !== null) return { text: row.answerText };
  if (row.answerValue !== null) return { value: row.answerValue };
  if (row.answerPoints) return { points: row.answerPoints };
  return null;
}

export function formatPoint(point: PinPoint): string {
  return `[${formatNumber(point.x, 5)}; ${formatNumber(point.y, 5)}]`;
}

/** Odpověď jako text (tabulka odpovědí, CSV, „Vaše odpověď“). */
export function formatAnswer(questionType: QuestionType, answer: Answer | null, optionText: (id: number) => string | undefined): string {
  if (!answer) return "";
  if ("optionId" in answer) return optionText(answer.optionId) ?? "";
  if ("optionIds" in answer) {
    const texts = answer.optionIds.map((id) => optionText(id) ?? "");
    return questionType === "ranking" ? texts.map((text, index) => `${index + 1}. ${text}`).join(" | ") : texts.join(" | ");
  }
  if ("text" in answer) return answer.text;
  if ("value" in answer) return questionType === "rating" ? `${answer.value} z 5` : String(answer.value);
  return answer.points.map(formatPoint).join(" | ");
}
