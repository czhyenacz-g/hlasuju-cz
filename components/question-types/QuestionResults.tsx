import type { ReactNode } from "react";
import { formatNumber, plural, respondentsLabel } from "../../lib/polls/question-types/catalog.ts";
import { leadingOptionIds, percentOf } from "../../lib/polls/question-types/results.ts";
import { resolveSettings } from "../../lib/polls/question-types/settings.ts";
import { correctAreaOf, correctOptionIdsOf, correctRangeOf, evaluateAnswer, isScored } from "../../lib/polls/question-types/correct.ts";
import type { Answer, CorrectAnswer, QuestionImage, QuestionResults as Results, QuestionSettings, QuestionType, RankingRow } from "../../lib/polls/types.ts";
import ResultsBarChart from "../ResultsBarChart.tsx";
import { ScaleLabels, Star } from "./AnswerForm.tsx";
import OpenAnswers from "./OpenAnswers.tsx";
import PinResults from "./PinResults.tsx";

export type ResultsQuestion = {
  id: number;
  questionType: QuestionType;
  settings: QuestionSettings | null;
  results: Results;
  options: { id: number; text: string; votes: number }[];
  images: QuestionImage[];
  totalVotes: number;
};

/**
 * Vyhodnocení otázky podle typu — moderátor, plátno, účastník i widget.
 * `answersBase` = adresa API /answers bez questionId (končí ? nebo &).
 * `correctOptionId` a `correctAnswer` smí volající předat jen u ukončené otázky.
 */
export default function QuestionResults({
  question,
  answersBase,
  imageProxyBase,
  myAnswer = null,
  correctOptionId = null,
  correctAnswer = null,
  large = false,
  columns = false,
  pinFitHeight,
}: {
  question: ResultsQuestion;
  answersBase: string;
  /** Jen moderátor: zdroj obrázku pro stažení PNG. */
  imageProxyBase?: string;
  myAnswer?: Answer | null;
  correctOptionId?: number | null;
  correctAnswer?: CorrectAnswer | null;
  large?: boolean;
  /** Plátno bez obrázku vedle: 5+ možností jako sloupce vedle sebe. */
  columns?: boolean;
  pinFitHeight?: string;
}) {
  const scored = { questionType: question.questionType, correctOptionId, correctAnswer, optionIds: question.options.map((option) => option.id) };
  const verdict = myAnswer ? evaluateAnswer(scored, myAnswer) : null;
  const body = renderResults();
  if (verdict === null || question.questionType === "single") return body;
  return (
    <div className="flex flex-col gap-4">
      <p className={`rounded-xl px-4 py-3 font-semibold ${verdict ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
        {verdict ? "✓ Odpověděli jste správně." : "× Tentokrát to nevyšlo."}
      </p>
      {body}
    </div>
  );

  function renderResults() {
  const { results, totalVotes } = question;
  const asColumns = columns && large && question.options.length >= 5;
  const endpoint = `${answersBase}questionId=${question.id}`;
  const note = large ? "text-lg text-gray-600 lg:text-xl" : "text-sm text-gray-600";

  if (results.type === "single") {
    return (
      <ResultsBarChart
        options={question.options}
        totalVotes={totalVotes}
        selectedOptionId={myAnswer && "optionId" in myAnswer ? myAnswer.optionId : null}
        correctOptionId={correctOptionId}
        leadingIds={leadingOptionIds(question.options)}
        large={large}
        columns={asColumns}
      />
    );
  }

  if (totalVotes === 0) {
    return (
      <p className={`rounded-2xl border-2 border-dashed border-gray-200 px-5 py-6 text-center text-gray-600 ${large ? "text-2xl" : ""}`}>
        Zatím nikdo neodpověděl.
      </p>
    );
  }

  switch (results.type) {
    case "multiple":
      return (
        <div className="flex flex-col gap-4">
          <ResultsBarChart
            options={question.options}
            totalVotes={totalVotes}
            selectedOptionIds={myAnswer && "optionIds" in myAnswer ? myAnswer.optionIds : undefined}
            correctOptionIds={correctOptionIdsOf(scored)}
            leadingIds={leadingOptionIds(question.options)}
            large={large}
            columns={asColumns}
          />
          <p className={note}>
            {respondentsLabel(totalVotes)} · vybraných odpovědí celkem: {results.selections}. Procenta jsou z počtu respondentů, jejich součet proto může přesáhnout
            100 %.
          </p>
        </div>
      );

    case "ranking":
      return (
        <div className="flex flex-col gap-4">
          {isScored(scored) && <CorrectOrder options={question.options} large={large} />}
          <RankingResults rows={results.rows} respondents={totalVotes} large={large} />
        </div>
      );

    case "rating":
    case "scale": {
      const settings = resolveSettings(results.type, question.settings);
      const mine = myAnswer && "value" in myAnswer ? myAnswer.value : null;
      return (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-3 gap-2 sm:gap-3">
            <Stat label="Průměr" value={results.average === null ? "—" : formatNumber(results.average)} large={large} highlight />
            <Stat label="Medián" value={results.median === null ? "—" : formatNumber(results.median)} large={large} />
            <Stat label={results.type === "rating" ? "Hodnotících" : "Odpovědí"} value={String(totalVotes)} large={large} />
          </dl>
          {results.type === "rating" ? (
            <RatingBars distribution={results.distribution} total={totalVotes} mine={mine} large={large} />
          ) : (
            <div>
              <Columns
                bars={results.distribution.map((row) => ({ label: String(row.value), count: row.count }))}
                total={totalVotes}
                heightClass={large ? "h-56 lg:h-72" : "h-40"}
                mineIndex={mine === null ? null : mine - settings.scaleMin}
                large={large}
                describe={(label) => `Hodnota ${label}`}
              />
              <ScaleLabels min={settings.scaleMin} max={settings.scaleMax} minLabel={settings.minLabel} maxLabel={settings.maxLabel} className={`mt-2 ${large ? "text-lg lg:text-xl" : "text-sm"}`} />
            </div>
          )}
          {mine !== null && (
            <p className={note}>
              Vaše odpověď: <span className="font-semibold text-gray-900">{mine}</span>
            </p>
          )}
        </div>
      );
    }

    case "open":
      return <OpenAnswers endpoint={endpoint} total={totalVotes} large={large} />;

    case "pin_on_image":
      return (
        <div className="flex flex-col gap-3">
          <PinResults
            image={question.images[0]}
            endpoint={endpoint}
            respondents={totalVotes}
            imageProxyUrl={imageProxyBase ? `${imageProxyBase}questionId=${question.id}` : undefined}
            fitHeight={pinFitHeight}
            fileName={`otazka-${question.id}`}
            correctArea={correctAreaOf(correctAnswer)}
          />
          <p className={note}>
            {respondentsLabel(totalVotes)} · {results.totalPoints} {plural(results.totalPoints, "označený bod", "označené body", "označených bodů")}
          </p>
        </div>
      );
    case "number":
      return <NumberResults results={results} total={totalVotes} range={correctRangeOf(correctAnswer)} mine={myAnswer && "value" in myAnswer ? myAnswer.value : null} large={large} />;
  }
  }
}

/** Správné pořadí u seřazení (pořadí z editoru). */
function CorrectOrder({ options, large }: { options: { id: number; text: string }[]; large: boolean }) {
  return (
    <div className={`rounded-2xl border-2 border-emerald-600 bg-emerald-50 p-4 ${large ? "text-xl lg:text-2xl" : ""}`}>
      <p className="font-semibold text-emerald-800">✓ Správné pořadí</p>
      <ol className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
        {options.map((option, index) => (
          <li key={option.id} className="font-semibold text-gray-900">
            {index + 1}. {option.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function rangeLabel(from: number, to: number): string {
  return from === to ? String(from) : `${from}–${to}`;
}

/** Číslo z rozmezí: průměr, medián, rozložení ve sloupcích a správný interval. */
function NumberResults({
  results,
  total,
  range,
  mine,
  large,
}: {
  results: Extract<Results, { type: "number" }>;
  total: number;
  range: { min: number; max: number } | null;
  mine: number | null;
  large: boolean;
}) {
  const inRange = (bin: { from: number; to: number }) => range !== null && bin.to >= range.min && bin.from <= range.max;
  const mineIndex = mine === null ? null : results.bins.findIndex((bin) => mine >= bin.from && mine <= bin.to);
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Průměr" value={results.average === null ? "—" : formatNumber(results.average)} large={large} highlight />
        <Stat label="Medián" value={results.median === null ? "—" : formatNumber(results.median)} large={large} />
        <Stat label="Odpovědí" value={String(total)} large={large} />
      </dl>
      <div>
        <Columns
          bars={results.bins.map((bin) => ({ label: rangeLabel(bin.from, bin.to), count: bin.count, correct: inRange(bin) }))}
          total={total}
          heightClass={large ? "h-56 lg:h-64 2xl:h-72" : "h-40"}
          mineIndex={mineIndex === -1 ? null : mineIndex}
          large={large}
          describe={(label) => `Odpovědi ${label}`}
          // Popisky jen u krajních sloupců — u 20 intervalů by se nevešly.
          sparseLabels={results.bins.length > 10}
        />
      </div>
      {range && (
        <p className={`font-semibold text-emerald-800 ${large ? "text-xl lg:text-2xl" : ""}`}>
          ✓ Správná odpověď: {rangeLabel(range.min, range.max)}
          <span className="sr-only"> (zelené sloupce)</span>
        </p>
      )}
      {mine !== null && (
        <p className={large ? "text-lg text-gray-600 lg:text-xl" : "text-sm text-gray-600"}>
          Vaše odpověď: <span className="font-semibold text-gray-900">{mine}</span>
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, large, highlight = false }: { label: string; value: ReactNode; large: boolean; highlight?: boolean }) {
  return (
    <div className={`rounded-2xl px-2 py-3 text-center ${highlight ? "bg-brand-light" : "bg-gray-100"}`}>
      <dt className={`text-gray-600 ${large ? "text-lg" : "text-xs sm:text-sm"}`}>{label}</dt>
      <dd className={`font-bold text-gray-900 ${large ? "text-5xl" : "text-2xl"}`}>{value}</dd>
    </div>
  );
}

function RatingBars({ distribution, total, mine, large }: { distribution: { value: number; count: number }[]; total: number; mine: number | null; large: boolean }) {
  return (
    <ul className={`flex flex-col ${large ? "gap-3" : "gap-2"}`}>
      {[...distribution].reverse().map((row) => {
        const percent = percentOf(row.count, total);
        return (
          <li key={row.value} className={`flex items-center gap-3 ${large ? "text-xl lg:text-2xl" : "text-sm"}`}>
            <span className={`flex w-12 shrink-0 items-center gap-1 ${large ? "lg:w-16" : ""} ${mine === row.value ? "font-bold text-brand-dark" : "font-semibold text-gray-800"}`}>
              {row.value}
              <Star filled className={large ? "h-7 w-7" : "h-5 w-5"} />
              <span className="sr-only">{plural(row.value, "hvězdička", "hvězdičky", "hvězdiček")}</span>
            </span>
            <span className={`min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100 ${large ? "h-7" : "h-4"}`}>
              <span className="block h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${percent}%` }} />
            </span>
            <span className={`shrink-0 text-right tabular-nums text-gray-700 ${large ? "w-36" : "w-20"}`}>
              {percent} % · {row.count}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Sloupcový graf počtů (škála, rozložení umístění). Popisky přímo u sloupců, žádná legenda. */
function Columns({
  bars,
  total,
  heightClass,
  mineIndex = null,
  large = false,
  describe,
  sparseLabels = false,
}: {
  bars: { label: string; count: number; correct?: boolean }[];
  total: number;
  heightClass: string;
  mineIndex?: number | null;
  large?: boolean;
  describe: (label: string) => string;
  sparseLabels?: boolean;
}) {
  const max = Math.max(1, ...bars.map((bar) => bar.count));
  return (
    <ul className="flex items-end gap-1 sm:gap-1.5">
      {bars.map((bar, index) => {
        const percent = percentOf(bar.count, total);
        const text = `${describe(bar.label)}: ${bar.count} (${percent} %)`;
        return (
          <li key={bar.label} title={text} className="flex min-w-0 flex-1 flex-col items-center">
            <span className="sr-only">{text}</span>
            <span aria-hidden="true" className={`flex w-full flex-col items-center justify-end ${heightClass}`}>
              {bar.count > 0 && <span className={`tabular-nums text-gray-700 ${large ? "text-lg" : "text-xs"}`}>{bar.count}</span>}
              <span
                className={`w-full max-w-[56px] rounded-t transition-all duration-500 ${bar.count === 0 ? (bar.correct ? "bg-emerald-300" : "bg-gray-200") : bar.correct ? "bg-emerald-600" : "bg-brand"}`}
                // Místo nahoře zůstává na popisek; prázdná hodnota = jen linka základny.
                style={{ height: bar.count === 0 ? 2 : `${(bar.count / max) * 80}%` }}
              />
            </span>
            <span
              aria-hidden="true"
              className={`mt-1 max-w-full whitespace-nowrap rounded px-1 font-semibold ${large ? "text-xl" : "text-xs sm:text-sm"} ${index === mineIndex ? "bg-brand text-white" : "text-gray-700"} ${
                sparseLabels && index !== 0 && index !== bars.length - 1 && index !== mineIndex ? "invisible" : ""
              } ${sparseLabels && index === bars.length - 1 ? "self-end" : sparseLabels && index === 0 ? "self-start" : ""}`}
            >
              {sparseLabels ? (index === bars.length - 1 ? bar.label.split("–").pop() : bar.label.split("–")[0]) : bar.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function RankingResults({ rows, respondents, large }: { rows: RankingRow[]; respondents: number; large: boolean }) {
  const maxPoints = Math.max(1, respondents * (rows.length - 1));
  return (
    <div className="flex flex-col gap-4">
      <ol className={`grid gap-3 ${large ? (rows.length === 3 || rows.length >= 5 ? "lg:grid-cols-3" : "lg:grid-cols-2") : ""}`}>
        {rows.map((row) => (
          <li key={row.optionId} className={`rounded-2xl border-2 bg-white p-4 ${row.rank === 1 ? "border-brand" : "border-gray-200"}`}>
            <div className="flex items-baseline gap-3">
              <span className={`shrink-0 font-bold text-brand-dark ${large ? "text-3xl" : "text-xl"}`}>
                {row.rank}.{row.tied && <span className="ml-1 text-xs font-semibold text-gray-600">shoda</span>}
              </span>
              <span className={`min-w-0 flex-1 break-words font-semibold text-gray-900 ${large ? "text-2xl" : "text-lg"}`}>{row.text}</span>
              <span className={`shrink-0 font-bold tabular-nums text-gray-900 ${large ? "text-2xl" : ""}`}>
                {row.points} {plural(row.points, "bod", "body", "bodů")}
              </span>
            </div>
            <div className={`mt-2 overflow-hidden rounded-full bg-gray-100 ${large ? "h-4" : "h-3"}`}>
              <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${(row.points / maxPoints) * 100}%` }} />
            </div>
            <p className={`mt-2 text-gray-600 ${large ? "text-lg" : "text-sm"}`}>
              Průměrné umístění: <span className="font-semibold text-gray-900">{row.averagePlace === null ? "—" : formatNumber(row.averagePlace)}</span> · na 1. místě:{" "}
              <span className="font-semibold text-gray-900">{row.firstPlaces}×</span>
            </p>
            <div className="mt-3">
              <p className="mb-1 text-xs text-gray-600">Kolikrát skončila na kterém místě</p>
              <Columns
                bars={row.placements.map((count, index) => ({ label: `${index + 1}.`, count }))}
                total={respondents}
                heightClass="h-16"
                describe={(label) => `${label} místo`}
              />
            </div>
          </li>
        ))}
      </ol>
      <p className={large ? "text-lg text-gray-600" : "text-sm text-gray-600"}>
        {respondentsLabel(respondents)}. Jak se počítá: v každé odpovědi dostane 1. místo {rows.length - 1} {plural(rows.length - 1, "bod", "body", "bodů")}, každé
        další o bod méně, poslední 0. Pořadí určuje součet bodů (metoda Borda).
      </p>
    </div>
  );
}
