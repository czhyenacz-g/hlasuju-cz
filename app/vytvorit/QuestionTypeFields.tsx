"use client";

import { useState } from "react";
import TypeSample from "../../components/question-types/TypeSample.tsx";
import { IntField } from "./CorrectAnswerFields.tsx";
import { LIMITS } from "../../lib/polls/limits.ts";
import { QUESTION_TYPES } from "../../lib/polls/question-types/catalog.ts";
import { resolveSettings } from "../../lib/polls/question-types/settings.ts";
import type { QuestionSettings, QuestionType } from "../../lib/polls/types.ts";

const fieldClass = "rounded-xl border-2 border-gray-200 bg-white px-3 py-2.5 text-gray-900 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10";

/** Výběr typu otázky. U nové otázky rozbalený, po výběru (a u uložených) jen řádek s možností změny. */
export function QuestionTypePicker({
  name,
  value,
  initiallyOpen,
  imagesEnabled,
  disabled,
  onChange,
}: {
  name: string;
  value: QuestionType;
  initiallyOpen: boolean;
  imagesEnabled: boolean;
  disabled: boolean;
  onChange: (type: QuestionType) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const current = QUESTION_TYPES.find((item) => item.type === value)!;

  if (!open) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-cream px-3 py-2">
        <span className="w-16 shrink-0">
          <TypeSample type={value} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-900">{current.label}</span>
          <span className="block text-xs text-gray-600">{current.hint}</span>
        </span>
        <button type="button" onClick={() => setOpen(true)} disabled={disabled} className="min-h-[44px] shrink-0 rounded-lg px-2 text-sm font-semibold text-brand hover:underline">
          Změnit typ
        </button>
      </div>
    );
  }

  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium text-gray-700">Jak se bude odpovídat?</legend>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {QUESTION_TYPES.map((item) => {
          const unavailable = item.type === "pin_on_image" && !imagesEnabled;
          return (
            <label
              key={item.type}
              className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-2.5 text-center transition focus-within:ring-4 focus-within:ring-brand/20 ${
                value === item.type ? "border-brand bg-brand-light/50" : "border-gray-200 bg-white hover:border-brand/50"
              } ${unavailable ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              <input
                type="radio"
                name={`type-${name}`}
                value={item.type}
                checked={value === item.type}
                disabled={unavailable}
                onChange={() => onChange(item.type)}
                className="sr-only"
              />
              <TypeSample type={item.type} />
              <span className="text-sm font-semibold text-gray-900">{item.label}</span>
              <span className="text-xs text-gray-600">{unavailable ? "Nahrávání obrázků není zapnuté." : item.hint}</span>
            </label>
          );
        })}
      </div>
      <button type="button" onClick={() => setOpen(false)} className="mt-1 min-h-[44px] text-sm font-semibold text-brand hover:underline">
        Hotovo, skrýt výběr
      </button>
    </fieldset>
  );
}

const SCALE_PRESETS: [number, number][] = [
  [0, 10],
  [1, 10],
  [1, 5],
  [1, 7],
];

/** Nastavení, která se týkají jen zvoleného typu (nic = typ žádná nemá). */
export function QuestionTypeSettings({
  type,
  settings,
  optionCount,
  disabled,
  onChange,
}: {
  type: QuestionType;
  settings: QuestionSettings;
  optionCount: number;
  disabled: boolean;
  onChange: (settings: QuestionSettings) => void;
}) {
  const s = resolveSettings(type, settings, optionCount);
  const set = (patch: QuestionSettings) => onChange({ ...settings, ...patch });
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

  switch (type) {
    case "multiple":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-gray-700">Nejméně vybrat</span>
            <select value={s.minSelections} disabled={disabled} onChange={(e) => set({ minSelections: Number(e.target.value) })} className={fieldClass}>
              {range(1, optionCount).map((count) => (
                <option key={count}>{count}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-gray-700">Nejvýš vybrat</span>
            <select
              value={settings.maxSelections ?? ""}
              disabled={disabled}
              onChange={(e) => set({ maxSelections: e.target.value ? Number(e.target.value) : null })}
              className={fieldClass}
            >
              <option value="">Bez omezení</option>
              {range(1, optionCount).map((count) => (
                <option key={count}>{count}</option>
              ))}
            </select>
          </label>
        </div>
      );

    case "open":
      return (
        <label className="flex flex-col gap-1.5 sm:max-w-xs">
          <span className="text-sm font-medium text-gray-700">Nejdelší odpověď</span>
          <select value={s.maxLength} disabled={disabled} onChange={(e) => set({ maxLength: Number(e.target.value) })} className={fieldClass}>
            {[...new Set([100, 250, LIMITS.DEFAULT_OPEN_ANSWER_LENGTH, 1000, LIMITS.MAX_OPEN_ANSWER_LENGTH, s.maxLength])]
              .sort((a, b) => a - b)
              .map((length) => (
                <option key={length} value={length}>
                  {length} znaků
                </option>
              ))}
          </select>
          <span className="text-xs text-gray-600">Odpovědi se ve výsledcích zobrazí celé — vám, na plátně i účastníkům.</span>
        </label>
      );

    case "scale": {
      const value = `${s.scaleMin}-${s.scaleMax}`;
      const presets = SCALE_PRESETS.some(([min, max]) => `${min}-${max}` === value) ? SCALE_PRESETS : [...SCALE_PRESETS, [s.scaleMin, s.scaleMax] as [number, number]];
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-gray-700">Rozsah škály</span>
            <select
              value={value}
              disabled={disabled}
              onChange={(e) => {
                const [scaleMin, scaleMax] = e.target.value.split("-").map(Number);
                set({ scaleMin, scaleMax });
              }}
              className={fieldClass}
            >
              {presets.map(([min, max]) => (
                <option key={`${min}-${max}`} value={`${min}-${max}`}>
                  {min}–{max}
                </option>
              ))}
            </select>
          </label>
          {(["minLabel", "maxLabel"] as const).map((key) => (
            <label key={key} className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-medium text-gray-700">Co znamená {key === "minLabel" ? s.scaleMin : s.scaleMax}</span>
              <input
                type="text"
                value={settings[key] ?? ""}
                disabled={disabled}
                maxLength={LIMITS.MAX_SCALE_LABEL_LENGTH}
                placeholder={key === "minLabel" ? "např. vůbec" : "např. naprosto"}
                onChange={(e) => set({ [key]: e.target.value })}
                className={fieldClass}
              />
            </label>
          ))}
        </div>
      );
    }

    case "pin_on_image":
      return (
        <label className="flex flex-col gap-1.5 sm:max-w-xs">
          <span className="text-sm font-medium text-gray-700">Kolik bodů může účastník označit</span>
          <select value={s.maxPoints} disabled={disabled} onChange={(e) => set({ maxPoints: Number(e.target.value) })} className={fieldClass}>
            {range(1, LIMITS.MAX_PIN_POINTS).map((count) => (
              <option key={count} value={count}>
                {count === 1 ? "Jeden bod" : `Nejvýš ${count}`}
              </option>
            ))}
          </select>
        </label>
      );

    case "number":
      return (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-gray-700">Rozmezí odpovědi (celá čísla)</span>
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <span>od</span>
            <IntField label="Nejmenší číslo" value={settings.numberMin ?? s.numberMin} onChange={(numberMin) => numberMin !== null && set({ numberMin })} />
            <span>do</span>
            <IntField label="Největší číslo" value={settings.numberMax ?? s.numberMax} onChange={(numberMax) => numberMax !== null && set({ numberMax })} />
          </div>
          <span className="text-xs text-gray-600">Účastník zadá číslo posuvníkem nebo ho napíše.</span>
        </div>
      );

    default:
      return null;
  }
}
