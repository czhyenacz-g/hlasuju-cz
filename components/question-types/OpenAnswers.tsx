"use client";

import { useEffect, useRef, useState } from "react";
import { plural } from "../../lib/polls/question-types/catalog.ts";
import { LIMITS } from "../../lib/polls/limits.ts";
import type { OpenAnswerRow, OpenAnswersPage } from "../../lib/polls/types.ts";

const SEARCH_DELAY_MS = 300;

/**
 * Všechny otevřené odpovědi v úplném znění: řazení, hledání, postupné
 * načítání. Text vykresluje React jako text (žádné HTML), odstavce
 * a zalomení drží `whitespace-pre-wrap`.
 *
 * `endpoint` = adresa /answers s questionId (moderátorská nebo veřejná).
 * `total` = počet odpovědí z průběžných výsledků; změna výpis obnoví.
 */
export default function OpenAnswers({ endpoint, total, large = false }: { endpoint: string; total: number; large?: boolean }) {
  const [order, setOrder] = useState<"newest" | "oldest">("newest");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<OpenAnswerRow[]>([]);
  const [found, setFound] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [reload, setReload] = useState(0);
  // Opožděná odpověď na starší dotaz nesmí přepsat novější.
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  async function load(from: number | null) {
    const id = ++requestId.current;
    setState("loading");
    try {
      const params = new URLSearchParams({ order, ...(query ? { q: query } : {}), ...(from === null ? {} : { cursor: String(from) }) });
      const response = await fetch(`${endpoint}&${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const page: OpenAnswersPage = await response.json();
      if (id !== requestId.current) return;
      setRows((current) => (from === null ? page.rows : [...current, ...page.rows]));
      setFound(page.total);
      setCursor(page.nextCursor);
      setState("ready");
    } catch {
      if (id === requestId.current) setState("error");
    }
  }

  useEffect(() => {
    void load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load čte právě tyhle hodnoty
  }, [endpoint, order, query, total, reload]);

  useEffect(() => () => void requestId.current++, []);

  const controlClass = "min-h-[44px] rounded-xl border-2 border-gray-200 bg-white px-3 text-sm text-gray-900 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          // Ve formuláři ani v promítání nesmí Enter spustit nic jiného.
          onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
          maxLength={LIMITS.MAX_ANSWER_SEARCH_LENGTH}
          placeholder="Hledat v odpovědích"
          aria-label="Hledat v odpovědích"
          className={`${controlClass} min-w-0 flex-1 basis-48`}
        />
        <select value={order} onChange={(event) => setOrder(event.target.value as typeof order)} aria-label="Řazení odpovědí" className={controlClass}>
          <option value="newest">Od nejnovějších</option>
          <option value="oldest">Od nejstarších</option>
        </select>
      </div>
      <p role="status" className={`mt-2 text-gray-600 ${large ? "text-lg" : "text-sm"}`}>
        {query ? `Nalezeno ${found} z ${total}` : `${found || total} ${plural(found || total, "odpověď", "odpovědi", "odpovědí")}`}
        {state === "loading" && " · načítám…"}
      </p>

      {rows.length > 0 && (
        // Na plátně dlaždice ve sloupcích (víc odpovědí najednou), jinak seznam.
        <ul className={large ? "mt-3 gap-4 [column-fill:balance] lg:columns-2 xl:columns-3" : "mt-3 flex flex-col gap-3"}>
          {rows.map((row) => (
            <li
              key={row.id}
              className={`rounded-xl border border-l-4 border-gray-200 border-l-brand bg-white text-gray-900 ${large ? "mb-4 break-inside-avoid px-5 py-4 text-xl lg:text-2xl" : "px-4 py-3"}`}
            >
              {row.label && <p className="mb-1 text-sm font-semibold text-gray-600">{row.label}</p>}
              <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {row.text}
              </p>
            </li>
          ))}
        </ul>
      )}
      {state === "ready" && rows.length === 0 && query && <p className="mt-3 text-gray-600">Hledanému textu neodpovídá žádná odpověď.</p>}
      {state === "error" && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          Odpovědi se nepodařilo načíst.{" "}
          <button type="button" onClick={() => setReload((value) => value + 1)} className="font-semibold underline">
            Zkusit znovu
          </button>
        </p>
      )}
      {cursor !== null && (
        <button
          type="button"
          onClick={() => void load(cursor)}
          disabled={state === "loading"}
          className="mt-4 min-h-[44px] w-full rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand disabled:opacity-60"
        >
          Načíst další ({rows.length} z {found})
        </button>
      )}
    </div>
  );
}
