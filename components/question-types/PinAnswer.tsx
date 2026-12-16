"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { plural } from "../../lib/polls/question-types/catalog.ts";
import { nudgePin, pinStyle, toPinPoint } from "../../lib/polls/question-types/pins.ts";
import { resolveSettings } from "../../lib/polls/question-types/settings.ts";
import type { PinPoint } from "../../lib/polls/types.ts";
import { SubmitFrame, type AnswerFormProps } from "./AnswerForm.tsx";

type Pin = PinPoint & { key: number };

/**
 * Označení míst v obrázku. Klepnutí přidá bod (při jednom bodu ho přesune),
 * značku jde přetáhnout nebo posouvat šipkami a odebrat. Souřadnice jsou
 * vždy vzhledem k obrázku (0–1), nikdy v pixelech obrazovky.
 */
export default function PinAnswer({ question, disabled, onSubmit }: AnswerFormProps) {
  const { maxPoints } = resolveSettings("pin_on_image", question.settings);
  const image = question.images[0];
  const [pins, setPins] = useState<Pin[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const areaRef = useRef<HTMLDivElement>(null);
  const nextKey = useRef(1);
  const dragging = useRef<number | null>(null);

  if (!image || failed) {
    return (
      <div className="rounded-2xl bg-gray-100 px-4 py-8 text-center text-gray-700">
        {image ? "Obrázek se teď nepodařilo načíst." : "U otázky chybí obrázek."}
        {image && (
          <button type="button" onClick={() => setFailed(false)} className="ml-2 font-semibold text-brand underline underline-offset-2">
            Zkusit znovu
          </button>
        )}
      </div>
    );
  }

  function addPin(point: PinPoint) {
    if (disabled) return;
    setNotice("");
    if (maxPoints === 1) {
      setPins((current) => [{ ...point, key: current[0]?.key ?? nextKey.current++ }]);
    } else if (pins.length < maxPoints) {
      const key = nextKey.current++;
      setPins((current) => [...current, { ...point, key }]);
    } else {
      setNotice(`Víc než ${maxPoints} ${plural(maxPoints, "bod", "body", "bodů")} označit nejde. Přesuňte nebo odeberte některý z nich.`);
    }
  }

  function onAreaClick(event: MouseEvent<HTMLDivElement>) {
    // Klepnutí na značku (konec přetažení) nový bod nepřidá.
    if (event.target instanceof Element && event.target.closest("[data-pin]")) return;
    addPin(toPinPoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect()));
  }

  function movePin(key: number, update: (point: PinPoint) => PinPoint) {
    setNotice("");
    setPins((current) => current.map((pin) => (pin.key === key ? { ...update(pin), key } : pin)));
  }

  function onPinMove(event: PointerEvent, key: number) {
    if (dragging.current !== key || !areaRef.current) return;
    const point = toPinPoint(event.clientX, event.clientY, areaRef.current.getBoundingClientRect());
    movePin(key, () => point);
  }

  function removePin(key: number) {
    setNotice("");
    setPins((current) => current.filter((pin) => pin.key !== key));
  }

  function onPinKey(event: KeyboardEvent, key: number) {
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      movePin(key, (point) => nudgePin(point, ...moves[event.key]));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removePin(key);
    }
  }

  return (
    <SubmitFrame
      question={question}
      answer={{ points: pins.map(({ x, y }) => ({ x, y })) }}
      disabled={disabled}
      onSubmit={onSubmit}
      hint={
        maxPoints === 1
          ? "Klepněte do obrázku. Bod můžete před odesláním přesunout nebo odebrat."
          : `Označte až ${maxPoints} ${plural(maxPoints, "místo", "místa", "míst")}. Označeno: ${pins.length}. Body můžete přesunout nebo odebrat.`
      }
    >
      {/* Obal přesně kopíruje obrázek (žádný okraj ani ořez) — proto pozice v % sedí při každé velikosti. */}
      <div ref={areaRef} onClick={onAreaClick} data-testid="pin-area" className={`relative w-full select-none ${disabled ? "" : "cursor-crosshair"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- viz components/QuestionImage.tsx */}
        <img
          src={image.url}
          alt={image.alt || "Obrázek k otázce"}
          width={image.width}
          height={image.height}
          draggable={false}
          onError={() => setFailed(true)}
          className="block h-auto w-full"
        />
        {pins.map((pin, index) => (
          <button
            key={pin.key}
            type="button"
            data-pin
            disabled={disabled}
            style={pinStyle(pin)}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragging.current = pin.key;
            }}
            onPointerMove={(event) => onPinMove(event, pin.key)}
            onPointerUp={() => (dragging.current = null)}
            onPointerCancel={() => (dragging.current = null)}
            onKeyDown={(event) => onPinKey(event, pin.key)}
            aria-label={`Bod ${index + 1}: ${Math.round(pin.x * 100)} % zleva, ${Math.round(pin.y * 100)} % shora. Šipkami posunete, klávesou Delete odeberete.`}
            className="group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full focus-visible:outline-none active:cursor-grabbing"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-white bg-brand text-xs font-bold text-white shadow-[0_0_0_2px_#293244] group-focus-visible:shadow-[0_0_0_2px_#293244,0_0_0_7px_rgba(101,88,180,0.6)]">
              {maxPoints > 1 ? index + 1 : ""}
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {pins.map((pin, index) => (
          <button
            key={pin.key}
            type="button"
            onClick={() => removePin(pin.key)}
            disabled={disabled}
            className="min-h-[44px] rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 hover:border-red-300 hover:text-red-700"
          >
            ✕ Odebrat bod{maxPoints > 1 ? ` ${index + 1}` : ""}
          </button>
        ))}
        {pins.length < maxPoints && (
          // Cesta bez myši: bod doprostřed a doladit šipkami. Vidět je jen při zaměření klávesnicí.
          <button
            type="button"
            onClick={() => addPin({ x: 0.5, y: 0.5 })}
            disabled={disabled}
            className="sr-only focus:not-sr-only focus:rounded-xl focus:border-2 focus:border-brand focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
          >
            Přidat bod doprostřed obrázku
          </button>
        )}
      </div>
      <p role="status" className="text-center text-sm font-semibold text-amber-800 empty:hidden">
        {notice}
      </p>
    </SubmitFrame>
  );
}
