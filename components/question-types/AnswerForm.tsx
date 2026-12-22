"use client";

import { useState, type ReactNode } from "react";
import { parseAnswer } from "../../lib/polls/question-types/answers.ts";
import { plural } from "../../lib/polls/question-types/catalog.ts";
import { describeSettings } from "../../lib/polls/question-types/describe.ts";
import { resolveSettings, type ResolvedSettings } from "../../lib/polls/question-types/settings.ts";
import type { Answer, PublicPollView } from "../../lib/polls/types.ts";
import PinAnswer from "./PinAnswer.tsx";
import RankingAnswer from "./RankingAnswer.tsx";

export type AnswerQuestion = NonNullable<PublicPollView["activeQuestion"]>;
export type AnswerFormProps = {
  question: AnswerQuestion;
  disabled: boolean;
  /** Vložený widget — menší prvky. */
  compact?: boolean;
  onSubmit: (answer: Answer) => void;
};

/**
 * Odpovídání podle typu otázky. Volající dá `key={question.id}`, aby se
 * rozdělaná odpověď nepřenesla k další otázce. Všechny typy se odesílají
 * jen tlačítkem „Odeslat odpověď“ — výběr sám nikdy nic neposílá
 * (hlídá test/ui/voting.test.tsx).
 */
export default function AnswerForm(props: AnswerFormProps) {
  switch (props.question.questionType) {
    case "multiple":
      return <MultipleAnswer {...props} />;
    case "open":
      return <OpenAnswer {...props} />;
    case "ranking":
      return <RankingAnswer {...props} />;
    case "rating":
      return <RatingAnswer {...props} />;
    case "scale":
      return <ScaleAnswer {...props} />;
    case "pin_on_image":
      return <PinAnswer {...props} />;
    case "number":
      return <NumberAnswer {...props} />;
    default:
      return <SingleAnswer {...props} />;
  }
}

function settingsOf(question: AnswerQuestion): ResolvedSettings {
  return resolveSettings(question.questionType, question.settings, question.options.length);
}

/**
 * Společný rámec: prvky typu, nápověda a tlačítko aktivní jen s platnou
 * odpovědí. Záměrně ne <form>: Enter v poli nebo přepínači by odpověď
 * odeslal bez vědomého stisku tlačítka.
 */
export function SubmitFrame({
  question,
  answer,
  disabled,
  hint,
  stickySubmit = false,
  onSubmit,
  children,
}: Pick<AnswerFormProps, "question" | "disabled" | "onSubmit"> & {
  answer: unknown;
  hint?: ReactNode;
  /** Tlačítko drží u spodního okraje displeje, aby u dlouhých možností nebylo přehlédnuté mimo obrazovku. */
  stickySubmit?: boolean;
  children: ReactNode;
}) {
  const parsed = parseAnswer(question, answer);
  function submit() {
    if (parsed.ok && !disabled) onSubmit(parsed.answer);
  }
  return (
    <div className="flex flex-col gap-4">
      {children}
      {hint && <p className="text-center text-sm text-gray-600">{hint}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={disabled || !parsed.ok}
        className={`min-h-[56px] w-full rounded-2xl bg-brand px-6 py-3 text-lg font-semibold text-white shadow-soft transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 ${
          // Přes možnosti nesmí tlačítko prosvítat, proto neaktivní plnou barvou.
          stickySubmit ? "sticky bottom-3 z-10 disabled:bg-gray-200 disabled:text-gray-600" : "disabled:opacity-50"
        }`}
      >
        {disabled ? "Odesílám…" : "Odeslat odpověď"}
      </button>
    </div>
  );
}

/** Odpověď jako karta s přepínačem / zaškrtávátkem. Klepnutí jen vybírá, nikdy neodesílá. */
function OptionCard({
  type,
  name,
  text,
  checked,
  disabled,
  dimmed = false,
  compact,
  onChange,
}: {
  type: "radio" | "checkbox";
  name?: string;
  text: string;
  checked: boolean;
  disabled: boolean;
  /** Nejde vybrat, protože je vybraný nejvyšší počet. */
  dimmed?: boolean;
  compact?: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex w-full cursor-pointer items-center gap-4 rounded-2xl border-2 px-5 font-semibold text-gray-900 transition focus-within:ring-4 focus-within:ring-brand/20 ${
        checked ? "border-brand bg-brand-light" : "border-gray-200 bg-white hover:border-brand/50"
      } ${dimmed ? "cursor-not-allowed opacity-50" : ""} ${compact ? "min-h-[48px] py-2.5" : "min-h-[64px] py-4 text-lg shadow-soft"}`}
    >
      <input type={type} name={name} checked={checked} disabled={disabled || dimmed} onChange={onChange} className="h-6 w-6 shrink-0 accent-brand" />
      <span className="min-w-0 break-words">{text}</span>
    </label>
  );
}

function SingleAnswer({ question, disabled, compact, onSubmit }: AnswerFormProps) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <SubmitFrame
      question={question}
      answer={{ optionId: picked }}
      disabled={disabled}
      onSubmit={onSubmit}
      stickySubmit
      hint={picked === null ? "Vyberte odpověď a potvrďte ji tlačítkem." : "Výběr ještě můžete změnit. Odešle se až tlačítkem."}
    >
      <div role="radiogroup" aria-label="Odpovědi" className={`flex flex-col ${compact ? "gap-2.5" : "gap-3"}`}>
        {question.options.map((option) => (
          <OptionCard
            key={option.id}
            type="radio"
            name={`answer-${question.id}`}
            text={option.text}
            checked={picked === option.id}
            disabled={disabled}
            compact={compact}
            onChange={() => setPicked(option.id)}
          />
        ))}
      </div>
    </SubmitFrame>
  );
}

function MultipleAnswer({ question, disabled, compact, onSubmit }: AnswerFormProps) {
  const [picked, setPicked] = useState<number[]>([]);
  const { maxSelections: max } = settingsOf(question);
  const full = picked.length >= max;
  const limit = describeSettings(question.questionType, question.settings, question.options.length);

  return (
    <SubmitFrame
      question={question}
      answer={{ optionIds: picked }}
      disabled={disabled}
      onSubmit={onSubmit}
      stickySubmit
      hint={`${limit} Vybráno: ${picked.length}`}
    >
      <div role="group" aria-label="Odpovědi" className={`flex flex-col ${compact ? "gap-2.5" : "gap-3"}`}>
        {question.options.map((option) => {
          const checked = picked.includes(option.id);
          return (
            <OptionCard
              key={option.id}
              type="checkbox"
              text={option.text}
              checked={checked}
              disabled={disabled}
              dimmed={!checked && full}
              compact={compact}
              onChange={() => setPicked((current) => (current.includes(option.id) ? current.filter((id) => id !== option.id) : [...current, option.id]))}
            />
          );
        })}
      </div>
    </SubmitFrame>
  );
}

function OpenAnswer({ question, disabled, compact, onSubmit }: AnswerFormProps) {
  const [text, setText] = useState("");
  const { maxLength } = settingsOf(question);
  return (
    <SubmitFrame
      question={question}
      answer={{ text }}
      disabled={disabled}
      onSubmit={onSubmit}
      hint="Vaši odpověď uvidí pořadatel a ve výsledcích i ostatní. Nepište do ní osobní údaje."
    >
      <label className="flex flex-col gap-1.5">
        <span className="sr-only">Vaše odpověď</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={maxLength}
          rows={compact ? 4 : 6}
          placeholder="Napište svou odpověď…"
          className="w-full resize-y rounded-2xl border-2 border-gray-200 bg-white px-4 py-3 text-lg text-gray-900 shadow-soft focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15"
        />
        <span className="text-right text-xs text-gray-500">
          {text.length} / {maxLength}
        </span>
      </label>
    </SubmitFrame>
  );
}

function RatingAnswer({ question, disabled, onSubmit }: AnswerFormProps) {
  const [value, setValue] = useState<number | null>(null);
  return (
    <SubmitFrame question={question} answer={{ value }} disabled={disabled} onSubmit={onSubmit}>
      <fieldset disabled={disabled}>
        <legend className="sr-only">Počet hvězdiček</legend>
        <div className="flex justify-center gap-1 sm:gap-2">
          {[1, 2, 3, 4, 5].map((star) => {
            const filled = value !== null && star <= value;
            return (
              <label key={star} className="cursor-pointer rounded-xl p-1 focus-within:ring-4 focus-within:ring-brand/30">
                <input type="radio" name={`stars-${question.id}`} value={star} checked={value === star} onChange={() => setValue(star)} className="sr-only" />
                <span className="sr-only">
                  {star} {plural(star, "hvězdička", "hvězdičky", "hvězdiček")}
                </span>
                <Star filled={filled} className="h-12 w-12 transition active:scale-90 sm:h-14 sm:w-14" />
              </label>
            );
          })}
        </div>
        <p aria-hidden="true" className="mt-3 text-center text-2xl font-bold text-gray-900">
          {value === null ? <span className="text-base font-normal text-gray-500">Klepněte na hvězdičku</span> : `${value} z 5`}
        </p>
      </fieldset>
    </SubmitFrame>
  );
}

export function Star({ filled, className }: { filled: boolean; className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`${className} ${filled ? "fill-amber-400 stroke-amber-600" : "fill-white stroke-gray-400"}`} strokeWidth="1.3" strokeLinejoin="round">
      <path d="M12 2.8l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.6l-5.8 3 1.1-6.4L2.6 9.6l6.5-.9z" />
    </svg>
  );
}

function ScaleAnswer({ question, disabled, onSubmit }: AnswerFormProps) {
  const [value, setValue] = useState<number | null>(null);
  const { scaleMin, scaleMax, minLabel, maxLabel } = settingsOf(question);
  const values = Array.from({ length: scaleMax - scaleMin + 1 }, (_, index) => scaleMin + index);
  return (
    <SubmitFrame question={question} answer={{ value }} disabled={disabled} onSubmit={onSubmit}>
      <fieldset disabled={disabled}>
        <legend className="sr-only">Hodnota na škále</legend>
        {/* Na mobilu se dlouhá škála zalomí do dvou řádků, tlačítka zůstanou velká. */}
        <div className={`grid gap-2 ${values.length > 7 ? "grid-cols-6 sm:flex" : "flex"}`}>
          {values.map((item) => (
            <label
              key={item}
              className={`flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center rounded-xl border-2 text-lg font-bold transition focus-within:ring-4 focus-within:ring-brand/30 ${
                value === item ? "scale-105 border-brand bg-brand text-white shadow-soft" : "border-gray-200 bg-white text-gray-900 hover:border-brand"
              }`}
            >
              <input type="radio" name={`scale-${question.id}`} value={item} checked={value === item} onChange={() => setValue(item)} className="sr-only" />
              {item}
              {item === scaleMin && minLabel && <span className="sr-only"> – {minLabel}</span>}
              {item === scaleMax && maxLabel && <span className="sr-only"> – {maxLabel}</span>}
            </label>
          ))}
        </div>
        <ScaleLabels min={scaleMin} max={scaleMax} minLabel={minLabel} maxLabel={maxLabel} className="mt-2 text-sm" />
      </fieldset>
    </SubmitFrame>
  );
}

/** Číslo z rozmezí: posuvník i pole pro přesné číslo. Bez výchozí hodnoty — nic se neodešle omylem. */
function NumberAnswer({ question, disabled, onSubmit }: AnswerFormProps) {
  const { numberMin, numberMax } = settingsOf(question);
  const [value, setValue] = useState<number | null>(null);
  const [text, setText] = useState("");
  const middle = Math.round((numberMin + numberMax) / 2);
  function fromText(raw: string) {
    const next = raw.replace(/[^\d-]/g, "").slice(0, 12);
    setText(next);
    setValue(/^-?\d+$/.test(next) ? Number(next) : null);
  }
  return (
    <SubmitFrame question={question} answer={{ value }} disabled={disabled} onSubmit={onSubmit} hint={`Celé číslo od ${numberMin} do ${numberMax}.`}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col items-center gap-1.5">
          <span className="text-sm font-medium text-gray-700">Vaše odpověď</span>
          <input
            type="text"
            inputMode="numeric"
            value={text}
            disabled={disabled}
            onChange={(event) => fromText(event.target.value)}
            placeholder={String(middle)}
            className="w-44 rounded-2xl border-2 border-gray-200 bg-white px-4 py-3 text-center text-3xl font-bold tabular-nums text-gray-900 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
          />
        </label>
        <div>
          <input
            type="range"
            min={numberMin}
            max={numberMax}
            step={1}
            value={value ?? middle}
            disabled={disabled}
            aria-label={`Posuvník od ${numberMin} do ${numberMax}`}
            onChange={(event) => {
              setValue(Number(event.target.value));
              setText(event.target.value);
            }}
            className={`h-10 w-full cursor-pointer accent-brand ${value === null ? "opacity-60" : ""}`}
          />
          <div aria-hidden="true" className="flex justify-between text-sm font-semibold text-gray-600">
            <span>{numberMin}</span>
            <span>{numberMax}</span>
          </div>
        </div>
      </div>
    </SubmitFrame>
  );
}

/** Popisky krajních hodnot škály (i ve výsledcích a na plátně). */
export function ScaleLabels({ min, max, minLabel, maxLabel, className = "" }: { min: number; max: number; minLabel: string; maxLabel: string; className?: string }) {
  if (!minLabel && !maxLabel) return null;
  return (
    <div aria-hidden="true" className={`flex justify-between gap-6 text-gray-600 ${className}`}>
      <span className="min-w-0 break-words">{minLabel && `${min} = ${minLabel}`}</span>
      <span className="min-w-0 break-words text-right">{maxLabel && `${max} = ${maxLabel}`}</span>
    </div>
  );
}
