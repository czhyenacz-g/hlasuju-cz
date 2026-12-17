"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { shuffle, dropIndex, moveItem } from "../../lib/polls/question-types/ordering.ts";
import { SubmitFrame, type AnswerFormProps } from "./AnswerForm.tsx";
import { Icon } from "../Icon.tsx";

type Drag = { id: number; from: number; to: number; startY: number; offset: number; size: number; centers: number[] };

/**
 * Seřazení preferencí. Přetažení za úchyt (dotyk i myš), tlačítka ↑ ↓ a na
 * úchytu i šipky klávesnice. Výchozí pořadí je pro každého náhodné, aby
 * neovlivňovalo výsledek.
 *
 * Během tažení se pořadí v DOM nemění — řádky se jen posouvají přes
 * transform a nové pořadí se uloží až po puštění (přesun prvku v DOM by
 * na mobilu dotyk přerušil).
 */
export default function RankingAnswer({ question, disabled, compact, onSubmit }: AnswerFormProps) {
  const [order, setOrder] = useState<number[]>(() => shuffle(question.options.map((option) => option.id)));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  // Po přesunu klávesnicí vrátit zaměření (React prvek v DOM přesune).
  const refocus = useRef<{ id: number; control: "handle" | "up" | "down" } | null>(null);

  useEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target) return;
    const row = listRef.current?.querySelector(`[data-option="${target.id}"]`);
    const control = row?.querySelector<HTMLButtonElement>(`[data-control="${target.control}"]`);
    (control && !control.disabled ? control : row?.querySelector<HTMLButtonElement>('[data-control="handle"]'))?.focus();
  }, [order]);

  const textOf = (id: number) => question.options.find((option) => option.id === id)?.text ?? "";

  function move(id: number, to: number, control: "handle" | "up" | "down") {
    const from = order.indexOf(id);
    if (disabled || to < 0 || to >= order.length || from === to) return;
    refocus.current = { id, control };
    setOrder(moveItem(order, from, to));
    setAnnouncement(`${textOf(id)}: ${to + 1}. místo z ${order.length}`);
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, id: number) {
    if (disabled || event.button !== 0 || !listRef.current) return;
    const rects = [...listRef.current.children].map((row) => row.getBoundingClientRect());
    const from = order.indexOf(id);
    const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      id,
      from,
      to: from,
      startY: event.clientY + window.scrollY,
      offset: 0,
      size: rects[from].height + gap,
      centers: rects.map((rect) => rect.top + rect.height / 2 + window.scrollY),
    });
  }

  function onDrag(event: PointerEvent) {
    if (!drag) return;
    // U okraje displeje stránku posunout, ať jde táhnout i delší seznam.
    if (event.clientY < 60) window.scrollBy(0, -12);
    else if (event.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
    const offset = event.clientY + window.scrollY - drag.startY;
    setDrag({ ...drag, offset, to: dropIndex(drag.centers, drag.from, offset) });
  }

  function endDrag(commit: boolean) {
    if (!drag) return;
    if (commit && drag.to !== drag.from) {
      setOrder(moveItem(order, drag.from, drag.to));
      setAnnouncement(`${textOf(drag.id)}: ${drag.to + 1}. místo z ${order.length}`);
    }
    setDrag(null);
  }

  function onHandleKey(event: KeyboardEvent, id: number, index: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(id, index + (event.key === "ArrowUp" ? -1 : 1), "handle");
  }

  function transformOf(index: number): string | undefined {
    if (!drag) return undefined;
    if (index === drag.from) return `translateY(${drag.offset}px) scale(1.02)`;
    if (index > drag.from && index <= drag.to) return `translateY(${-drag.size}px)`;
    if (index < drag.from && index >= drag.to) return `translateY(${drag.size}px)`;
    return undefined;
  }

  const arrowClass =
    "flex h-11 w-9 items-center justify-center rounded-lg text-lg font-bold text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 disabled:opacity-25 sm:w-11";

  return (
    <SubmitFrame
      question={question}
      answer={{ optionIds: order }}
      disabled={disabled}
      onSubmit={onSubmit}
      hint="Nahoru dejte to, co preferujete nejvíc. Přetáhněte za ⠿, nebo použijte šipky."
    >
      <ol ref={listRef} className="flex flex-col gap-2.5">
        {order.map((id, index) => {
          const dragged = drag?.id === id;
          return (
            <li
              key={id}
              data-option={id}
              style={{ transform: transformOf(index) }}
              className={`flex items-center gap-1 rounded-2xl border-2 bg-white pr-1 ${compact ? "min-h-[52px]" : "min-h-[60px] shadow-soft"} ${
                dragged ? "relative z-10 border-brand shadow-lg" : `border-gray-200 ${drag ? "transition-transform duration-150" : ""}`
              }`}
            >
              <button
                type="button"
                data-control="handle"
                disabled={disabled}
                onPointerDown={(event) => startDrag(event, id)}
                onPointerMove={onDrag}
                onPointerUp={() => endDrag(true)}
                onPointerCancel={() => endDrag(false)}
                onKeyDown={(event) => onHandleKey(event, id, index)}
                aria-label={`${textOf(id)}, ${index + 1}. místo. Šipkami nahoru a dolů změníte pořadí.`}
                className="flex min-h-[52px] shrink-0 cursor-grab touch-none select-none items-center gap-2 self-stretch rounded-l-xl pl-3 pr-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 active:cursor-grabbing"
              >
                <span aria-hidden="true" className="text-xl leading-none text-gray-400">
                  ⠿
                </span>
                <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
                  {(drag ? (dragged ? drag.to : shiftedIndex(index, drag)) : index) + 1}
                </span>
              </button>
              <span className={`min-w-0 flex-1 break-words py-2 font-semibold text-gray-900 ${compact ? "" : "text-lg"}`}>{textOf(id)}</span>
              <button type="button" data-control="up" onClick={() => move(id, index - 1, "up")} disabled={disabled || index === 0} aria-label={`Posunout nahoru: ${textOf(id)}`} className={arrowClass}>
                <Icon name="arrowUp" className="h-5 w-5" />
              </button>
              <button
                type="button"
                data-control="down"
                onClick={() => move(id, index + 1, "down")}
                disabled={disabled || index === order.length - 1}
                aria-label={`Posunout dolů: ${textOf(id)}`}
                className={arrowClass}
              >
                <Icon name="arrowDown" className="h-5 w-5" />
              </button>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </SubmitFrame>
  );
}

/** Pozice netaženého řádku, jak bude po puštění. */
function shiftedIndex(index: number, drag: Drag): number {
  if (index > drag.from && index <= drag.to) return index - 1;
  if (index < drag.from && index >= drag.to) return index + 1;
  return index;
}
