import type { QuestionSettings, QuestionType } from "../types.ts";
import { plural } from "./catalog.ts";
import { resolveSettings } from "./settings.ts";

/** Jednou větou, jak se odpovídá — plátno a řídicí konzole. */
export function describeSettings(type: QuestionType, settings: QuestionSettings | null, optionCount: number): string {
  const s = resolveSettings(type, settings, optionCount);
  switch (type) {
    case "single":
      return "Vyberte jednu možnost.";
    case "multiple":
      if (s.minSelections === s.maxSelections) return `Vyberte přesně ${s.maxSelections} ${plural(s.maxSelections, "možnost", "možnosti", "možností")}.`;
      if (s.maxSelections < optionCount) return `Vyberte ${s.minSelections}–${s.maxSelections} ${plural(s.maxSelections, "možnost", "možnosti", "možností")}.`;
      return s.minSelections > 1 ? `Vyberte aspoň ${s.minSelections} ${plural(s.minSelections, "možnost", "možnosti", "možností")}.` : "Můžete vybrat více možností.";
    case "open":
      return `Napište odpověď vlastními slovy (nejvýš ${s.maxLength} znaků).`;
    case "ranking":
      return "Seřaďte možnosti od té, kterou preferujete nejvíc.";
    case "rating":
      return "Ohodnoťte 1 až 5 hvězdičkami.";
    case "scale":
      return `Vyberte číslo na škále ${s.scaleMin}–${s.scaleMax}.`;
    case "number":
      return `Zadejte celé číslo od ${s.numberMin} do ${s.numberMax}.`;
    case "pin_on_image":
      return s.maxPoints === 1 ? "Označte jedno místo v obrázku." : `Označte v obrázku až ${s.maxPoints} ${plural(s.maxPoints, "místo", "místa", "míst")}.`;
  }
}
