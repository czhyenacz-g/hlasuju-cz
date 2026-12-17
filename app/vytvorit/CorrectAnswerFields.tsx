"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { LIMITS } from "../../lib/polls/limits.ts";
import { resolveSettings } from "../../lib/polls/question-types/settings.ts";
import type { CorrectArea, QuestionSettings, QuestionType } from "../../lib/polls/types.ts";

/**
 * Správná odpověď typů, které ji nemají přímo u možností (seřazení, bod
 * v obrázku, číslo z rozmezí). Více možností a jedna možnost se označují
 * přímo u odpovědí v editoru. Vše je nepovinné — bez správné odpovědi je
 * otázka obyčejná anketa.
 */
export type CorrectDraft = {
  correctRanking: boolean;
  correctArea: CorrectArea | null;
  /** null = interval vypnutý; jednotlivé meze null = ještě nevyplněné. */
  correctRange: { min: number | null; max: number | null } | null;
};

const boxClass = "rounded-xl bg-pastel-green/60 px-3 py-2.5 text-sm text-gray-800";

export function CorrectAnswerFields({
  type,
  settings,
  draft,
  imageUrl,
  onChange,
}: {
  type: QuestionType;
  settings: QuestionSettings;
  draft: CorrectDraft;
  /** Bod v obrázku: náhled obrázku (nahraný i ještě nenahraný). */
  imageUrl: string | null;
  onChange: (patch: Partial<CorrectDraft>) => void;
}) {
  const s = resolveSettings(type, settings);

  if (type === "ranking") {
    return (
      <label className={`flex items-start gap-2 ${boxClass}`}>
        <input type="checkbox" checked={draft.correctRanking} onChange={(e) => onChange({ correctRanking: e.target.checked })} className="mt-0.5 h-4 w-4 accent-emerald-700" />
        <span>
          <span className="font-medium">Pořadí zadané výše je správné</span>
          <span className="block text-xs text-gray-600">Body dostane jen ten, kdo seřadí všechny možnosti přesně takto. Účastníci je uvidí zamíchané.</span>
        </span>
      </label>
    );
  }

  if (type === "number") {
    const range = draft.correctRange;
    return (
      <div className={boxClass}>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={range !== null}
            onChange={(e) => onChange({ correctRange: e.target.checked ? { min: null, max: null } : null })}
            className="mt-0.5 h-4 w-4 accent-emerald-700"
          />
          <span className="font-medium">Nastavit správnou odpověď (interval)</span>
        </label>
        {range && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span>Správně je od</span>
            <IntField label="Správně od" value={range.min} onChange={(min) => onChange({ correctRange: { ...range, min } })} />
            <span>do</span>
            <IntField label="Správně do" value={range.max} onChange={(max) => onChange({ correctRange: { ...range, max } })} />
            <span className="basis-full text-xs text-gray-600">
              Včetně obou čísel. Jedno přesné číslo = stejné „od“ i „do“. Musí ležet v rozmezí {s.numberMin}–{s.numberMax}.
            </span>
          </div>
        )}
      </div>
    );
  }

  if (type === "pin_on_image") {
    const oneOnly = s.maxPoints === 1;
    return (
      <div className={boxClass}>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={draft.correctArea !== null}
            disabled={!oneOnly && draft.correctArea === null}
            onChange={(e) => onChange({ correctArea: e.target.checked ? { x: 0.35, y: 0.35, width: 0.3, height: 0.3 } : null })}
            className="mt-0.5 h-4 w-4 accent-emerald-700"
          />
          <span>
            <span className="font-medium">Nastavit správnou oblast</span>
            <span className="block text-xs text-gray-600">
              {oneOnly ? "Správně odpoví ten, jehož bod padne do vyznačeného obdélníku." : "Jde jen u otázky, kde účastník označí jeden bod."}
            </span>
          </span>
        </label>
        {draft.correctArea && (
          <div className="mt-2">
            {imageUrl ? (
              <>
                <p className="mb-1.5 text-xs text-gray-600">Tažením přes obrázek vyznačte správnou oblast.</p>
                <AreaPicker src={imageUrl} area={draft.correctArea} onChange={(correctArea) => onChange({ correctArea })} />
              </>
            ) : (
              <p className="text-xs text-gray-600">Nejdřív nahrajte obrázek.</p>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
}

/** Celé číslo s rozepsaným textem (mínus, prázdné pole) — hodnota se předá, až je platná. */
export function IntField({ label, value, onChange, className = "w-28" }: { label: string; value: number | null; onChange: (value: number | null) => void; className?: string }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => {
    setText((current) => (current.trim() === "" ? value === null : Number(current) === value) ? current : value === null ? "" : String(value));
  }, [value]);
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={text}
      maxLength={12}
      onChange={(e) => {
        const next = e.target.value.replace(/[^\d-]/g, "");
        setText(next);
        const parsed = /^-?\d+$/.test(next) ? Number(next) : null;
        if (parsed === null || Math.abs(parsed) <= LIMITS.MAX_NUMBER_ABS) onChange(parsed);
      }}
      className={`${className} rounded-lg border-2 border-gray-200 bg-white px-2 py-1 text-gray-900 tabular-nums focus:border-brand focus:outline-none`}
    />
  );
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Obdélník tažením přes obrázek (myš i prst). Souřadnice 0–1 vůči obrázku. */
function AreaPicker({ src, area, onChange }: { src: string; area: CorrectArea; onChange: (area: CorrectArea) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  function point(event: PointerEvent) {
    const box = ref.current!.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
  }
  function update(event: PointerEvent) {
    if (!start.current) return;
    const end = point(event);
    const x = Math.min(start.current.x, end.x);
    const y = Math.min(start.current.y, end.y);
    const width = Math.abs(end.x - start.current.x);
    const height = Math.abs(end.y - start.current.y);
    // Klepnutí bez tažení oblast nemaže.
    if (width > 0.01 && height > 0.01) onChange({ x, y, width, height });
  }

  return (
    <div
      ref={ref}
      className="relative inline-block max-w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = point(event);
      }}
      onPointerMove={update}
      onPointerUp={(event) => {
        update(event);
        start.current = null;
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- náhled v editoru */}
      <img src={src} alt="" draggable={false} className="block max-h-80 w-auto max-w-full rounded-lg" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute rounded border-2 border-emerald-600 bg-emerald-400/30 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]"
        style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }}
      />
    </div>
  );
}
