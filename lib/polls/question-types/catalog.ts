import type { QuestionType } from "../types.ts";

/** Přehled typů otázek — jedno místo pro editor, konzoli, e-mail i CSV. Pořadí = pořadí ve výběru. */
export const QUESTION_TYPES: { type: QuestionType; label: string; hint: string }[] = [
  { type: "single", label: "Jedna možnost", hint: "Každý vybere právě jednu odpověď." },
  { type: "multiple", label: "Více možností", hint: "Každý může vybrat několik odpovědí." },
  { type: "open", label: "Otevřená otázka", hint: "Každý napíše odpověď vlastními slovy." },
  { type: "ranking", label: "Seřazení preferencí", hint: "Každý seřadí možnosti od nejlepší." },
  { type: "rating", label: "Hodnocení hvězdičkami", hint: "Hodnocení 1 až 5 hvězdiček." },
  { type: "scale", label: "Hodnoticí škála", hint: "Číslo na škále, třeba od 0 do 10." },
  { type: "pin_on_image", label: "Bod v obrázku", hint: "Odpovězte kliknutím do obrázku." },
  { type: "number", label: "Číslo z rozmezí", hint: "Odhad čísla, třeba od 5 do 400." },
];

export const QUESTION_TYPE_LABEL = Object.fromEntries(QUESTION_TYPES.map((item) => [item.type, item.label])) as Record<QuestionType, string>;

export function isQuestionType(value: unknown): value is QuestionType {
  return QUESTION_TYPES.some((item) => item.type === value);
}

/** Typy s předem zadanými možnostmi. */
export function hasOptions(type: QuestionType): boolean {
  return type === "single" || type === "multiple" || type === "ranking";
}

/** České tvary podle počtu: 1 / 2–4 / ostatní. */
export function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  return count >= 2 && count <= 4 ? few : many;
}

export function respondentsLabel(count: number): string {
  return `${count} ${plural(count, "respondent", "respondenti", "respondentů")}`;
}

/** „5 hlasů“ u jedné možnosti, jinak „5 respondentů“ (jeden respondent může vybrat víc odpovědí). */
export function countLabel(type: QuestionType, count: number): string {
  return type === "single" ? `${count} ${plural(count, "hlas", "hlasy", "hlasů")}` : respondentsLabel(count);
}

/** Číslo s desetinnou čárkou, nejvýš `digits` míst. */
export function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString("cs-CZ", { maximumFractionDigits: digits, useGrouping: false });
}
