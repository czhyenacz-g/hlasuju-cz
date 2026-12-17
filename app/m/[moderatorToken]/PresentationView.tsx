"use client";

import { useEffect, useRef, useState } from "react";
import QrCode from "../../../components/QrCode.tsx";
import { QuestionImages } from "../../../components/QuestionImage.tsx";
import QuestionLink from "../../../components/QuestionLink.tsx";
import { ScaleLabels, Star } from "../../../components/question-types/AnswerForm.tsx";
import QuestionResults from "../../../components/question-types/QuestionResults.tsx";
import SlideBody from "../../../components/SlideBody.tsx";
import { hasOptions } from "../../../lib/polls/question-types/catalog.ts";
import { describeSettings } from "../../../lib/polls/question-types/describe.ts";
import { resolveSettings } from "../../../lib/polls/question-types/settings.ts";
import { LIMITS } from "../../../lib/polls/limits.ts";
import { formatElapsed } from "../../../lib/polls/format-elapsed.ts";
import { useElapsedSeconds } from "../../../lib/polls/use-elapsed.ts";
import { confirmReopen, type ModeratorAction } from "./QuestionControls.tsx";
import type { ModeratorPollView, ModeratorQuestionView } from "../../../lib/polls/types.ts";
import { Icon } from "../../../components/Icon.tsx";

const LETTERS = "ABCDEFGHIJ";

function formatCode(code: string) {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

function isInteractive(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("button, a, input, textarea, select"));
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest("input, textarea, select")));
}

function respondedLabel(count: number) {
  if (count === 1) return "Odpověděl 1 účastník";
  return count >= 2 && count <= 4 ? `Odpověděli ${count} účastníci` : `Odpovědělo ${count} účastníků`;
}

function answersLabel(count: number) {
  if (count === 1) return "1 odpověď";
  return count >= 2 && count <= 4 ? `${count} odpovědi` : `${count} odpovědí`;
}

/**
 * Promítací režim prezentace — celá obrazovka, velké písmo, vysoký kontrast,
 * ovládání jen nenápadně dole. Prezentující používá hlavně „Další“:
 *   → / PageDown / mezerník / Enter … další slajd
 *   ← / PageUp … předchozí slajd
 *   R … výsledky otázky, Q … QR kód, F … celá obrazovka, Esc … zpět do řízení
 * Přechod řeší server (navigate-slide.ts): odchodem z otázky se odpovídání
 * uzavře, prvním vstupem na neodehranou otázku se otevře. Návrat na
 * odehranou otázku ji znovu neotevře (jen tlačítko „Znovu otevřít“).
 * Zkratky nereagují při psaní do textového pole.
 */
export default function PresentationView({
  poll,
  moderatorToken,
  slide,
  slideIndex,
  publicUrl,
  pending,
  error,
  onNavigate,
  onAction,
  onClose,
}: {
  poll: ModeratorPollView;
  moderatorToken: string;
  slide: ModeratorQuestionView;
  slideIndex: number;
  publicUrl: string;
  pending: boolean;
  error: string | null;
  onNavigate: (slideId: number) => void;
  onAction: (action: ModeratorAction, questionId?: number) => void;
  onClose: () => void;
}) {
  const [resultsOverride, setResultsOverride] = useState<{ slideId: number; visible: boolean } | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [leaderboardPage, setLeaderboardPage] = useState<{ slideId: number; page: number }>({ slideId: slide.id, page: 0 });
  const page = leaderboardPage.slideId === slide.id ? leaderboardPage.page : 0;

  const isQuestion = slide.kind === "question";
  const showResults = resultsOverride?.slideId === slide.id ? resultsOverride.visible : slide.status === "ended";
  const elapsedSeconds = useElapsedSeconds(slide.id, slide.timer);

  const previous = poll.questions[slideIndex - 1];
  const next = poll.questions[slideIndex + 1];

  // Aktuální hodnoty pro klávesové zkratky bez znovuregistrace listeneru.
  const stateRef = useRef({ slide, previous, next, pending, showResults, showQr });
  stateRef.current = { slide, previous, next, pending, showResults, showQr };

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
      const { slide: current, previous: before, next: following, pending: busy, showResults: visible } = stateRef.current;
      switch (event.key) {
        case " ":
        case "Enter":
          // Zaměřené tlačítko si mezerník/Enter obslouží samo (jinak dvojí akce).
          if (isInteractive(event.target)) return;
          event.preventDefault();
          if (following && !busy) onNavigate(following.id);
          break;
        case "ArrowRight":
        case "PageDown":
          event.preventDefault();
          if (following && !busy) onNavigate(following.id);
          break;
        case "ArrowLeft":
        case "PageUp":
          event.preventDefault();
          if (before && !busy) onNavigate(before.id);
          break;
        case "r":
        case "R":
          if (current.kind === "question") setResultsOverride({ slideId: current.id, visible: !visible });
          break;
        case "q":
        case "Q":
          setShowQr((value) => !value);
          break;
        case "f":
        case "F":
          toggleFullscreen();
          break;
        case "Escape":
          if (stateRef.current.showQr) setShowQr(false);
          else if (!document.fullscreenElement) onClose();
          break;
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNavigate, onClose]);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const leaderboardPages = slide.leaderboard ? Math.max(1, Math.ceil(slide.leaderboard.entries.length / LIMITS.LEADERBOARD_PAGE_SIZE)) : 1;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white text-gray-900">
      <header
        className="relative flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-gray-100 px-6 py-3 lg:px-12"
      >
        <p className="text-lg text-gray-600 lg:text-2xl">
          Hlasujte na <span className="font-bold text-gray-900">hlasuju.cz</span> · kód{" "}
          <span className="font-bold tracking-widest text-brand">{formatCode(poll.publicCode)}</span>
          {poll.registeredParticipants !== null && (
            <span className="ml-4 font-semibold text-gray-700" title="Počet lidí, kteří zadali jméno">
              👥 {poll.registeredParticipants}
            </span>
          )}
        </p>
        <p className="flex items-center text-base font-semibold text-gray-500 lg:text-xl">
          {slideIndex + 1} / {poll.questions.length}
          {isQuestion && slide.status === "active" && <span className="ml-3 text-green-700">● odpovídá se</span>}
          {isQuestion && slide.status === "ended" && <span className="ml-3 text-gray-500">odpovídání ukončeno</span>}
          {elapsedSeconds !== null && (
            <span role="timer" aria-live="off" aria-label="Uplynulý čas" className="ml-4 tabular-nums text-gray-500">
              {formatElapsed(elapsedSeconds)}
            </span>
          )}
        </p>
      </header>

      {/* Pozadí jen v ploše slajdu mezi lištami — lišta s kódem ani
          ovládání ho nepřekrývají. Bez ztlumení (přání autora); odpovědi
          mají vlastní bílý podklad. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {poll.backgroundImage && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- obrázek z Content API, jen dekorace */}
            <img src={poll.backgroundImage.url} alt="" className="h-full w-full object-cover" />
          </div>
        )}
        <main className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5 lg:px-12 lg:py-6">
          {slide.kind === "question" && <QuestionSlide key={slide.id} slide={slide} moderatorToken={moderatorToken} showResults={showResults} />}
          {slide.kind === "content" && <ContentSlide slide={slide} />}
          {slide.kind === "results" && <ResultsSlide key={slide.id} slide={slide} poll={poll} moderatorToken={moderatorToken} />}
          {slide.kind === "leaderboard" && <LeaderboardSlide slide={slide} page={page} />}
        </main>
      </div>

      <footer
        className="relative flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-6 py-3 lg:px-12"
      >
        <p className="text-xl font-semibold text-gray-700 lg:text-2xl">
          {isQuestion
            ? slide.status === "prepared"
              ? "Odpovídání se otevře po zobrazení"
              : `${slide.status === "active" ? "Přijato" : "Celkem"}: ${answersLabel(slide.totalVotes)}`
            : !next
              ? "Konec prezentace"
              : ""}
        </p>
        {/* Ovládání je záměrně tlumené — v promítání nemá rušit. */}
        <div className="flex flex-wrap items-center gap-2 opacity-60 transition hover:opacity-100 focus-within:opacity-100">
          {error && <span className="mr-2 text-sm text-red-600">{error}</span>}
          {isQuestion && slide.status === "active" && (
            <button
              type="button"
              onClick={() => onAction("close", slide.id)}
              disabled={pending}
              className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
              title="Uzavřít odpovídání bez přechodu na další slajd"
            >
              ■ Ukončit odpovídání
            </button>
          )}
          {isQuestion && slide.status === "ended" && (
            <button
              type="button"
              onClick={() => confirmReopen() && onAction("activate", slide.id)}
              disabled={pending}
              className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
              title="Znovu otevřít odpovídání (dosavadní odpovědi zůstanou)"
            >
              <span className="inline-flex items-center gap-1.5"><Icon name="rotate" />Znovu otevřít</span>
            </button>
          )}
          {isQuestion && (
            <button
              type="button"
              onClick={() => setResultsOverride({ slideId: slide.id, visible: !showResults })}
              className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-semibold"
              title="Zobrazit/skrýt výsledky (R)"
              aria-pressed={showResults}
            >
              <span className="inline-flex items-center gap-1.5"><Icon name={showResults ? "eyeOff" : "chart"} />Výsledky</span>
            </button>
          )}
          {slide.kind === "leaderboard" && leaderboardPages > 1 && (
            <button
              type="button"
              onClick={() => setLeaderboardPage({ slideId: slide.id, page: (page + 1) % leaderboardPages })}
              className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-semibold"
              title="Další místa žebříčku"
            >
              {page + 1 < leaderboardPages ? `Další místa (${page + 2}/${leaderboardPages}) ↓` : "Zpět na první místa ↑"}
            </button>
          )}
          <button type="button" onClick={() => setShowQr(true)} className="flex h-9 w-10 items-center justify-center rounded-xl border border-gray-300" title="QR kód (Q)" aria-label="QR kód">
            <Icon name="qr" />
          </button>
          <button type="button" onClick={toggleFullscreen} className="flex h-9 w-10 items-center justify-center rounded-xl border border-gray-300" title="Celá obrazovka (F)" aria-label="Celá obrazovka">
            <Icon name="maximize" />
          </button>
          <button type="button" onClick={onClose} className="flex h-9 w-10 items-center justify-center rounded-xl border border-gray-300" title="Zavřít a vrátit se do řízení (Esc)" aria-label="Zavřít promítání">
            <Icon name="x" />
          </button>
          <button
            type="button"
            onClick={() => previous && onNavigate(previous.id)}
            disabled={!previous || pending}
            className="flex h-9 w-10 items-center justify-center rounded-xl border border-gray-300 disabled:opacity-30"
            title="Předchozí slajd (←)"
            aria-label="Předchozí slajd"
          >
            <Icon name="arrowLeft" />
          </button>
          <button
            type="button"
            onClick={() => next && onNavigate(next.id)}
            disabled={!next || pending}
            className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-30"
            title={isQuestion && slide.status === "active" ? "Uzavřít odpovídání a pokračovat (→, mezerník)" : "Další slajd (→, mezerník)"}
          >
            <span className="inline-flex items-center gap-1.5">Další<Icon name="arrowRight" /></span>
          </button>
        </div>
      </footer>

      {showQr && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-6 bg-white p-6 text-center"
          onClick={() => setShowQr(false)}
          role="dialog"
          aria-label="QR kód pro připojení"
        >
          <QrCode value={publicUrl} size={Math.min(520, typeof window !== "undefined" ? window.innerHeight - 260 : 420)} />
          <p className="text-3xl text-gray-700 lg:text-5xl">
            <span className="font-bold text-gray-900">hlasuju.cz</span> · kód{" "}
            <span className="font-bold tracking-widest text-brand">{formatCode(poll.publicCode)}</span>
          </p>
          <p className="text-sm text-gray-400">Kliknutím nebo klávesou Q zavřete</p>
        </div>
      )}
    </div>
  );
}

// Odpovědi pod obrázky: vyrovnané řádky (4 = 2 × 2, nikdy 3 + 1).
// Celé názvy tříd kvůli Tailwindu (dynamicky složené by se nevygenerovaly).
const STACKED_OPTION_COLUMNS: Record<number, number> = { 2: 2, 3: 3, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5 };
const GRID_COLUMNS_CLASS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
};

/** Výsledky na plátno podle typu otázky (stejné i pro slajd výsledků). */
function SlideResults({ question, moderatorToken, columns = false }: { question: ModeratorQuestionView; moderatorToken: string; columns?: boolean }) {
  return (
    <QuestionResults
      question={question}
      answersBase={`/api/polls/moderator/${moderatorToken}/answers?`}
      imageProxyBase={`/api/polls/moderator/${moderatorToken}/question-image?`}
      // Vyhodnocení až po uzavření otázky — během odpovídání (i po
      // znovuotevření) se správná odpověď na plátně neukáže.
      correctOptionId={question.status === "ended" ? question.correctOptionId : null}
      correctAnswer={question.status === "ended" ? question.correctAnswer : null}
      columns={columns}
      pinFitHeight="max(16rem, 100vh - 24rem)"
      large
    />
  );
}

/** Co účastníci dělají v telefonu — typy bez vypsaných odpovědí. */
function AnswerPrompt({ slide }: { slide: ModeratorQuestionView }) {
  const settings = resolveSettings(slide.questionType, slide.settings, slide.options.length);
  return (
    <div className="mx-auto w-full max-w-5xl rounded-3xl border-2 border-gray-200 bg-white/80 p-6 text-center lg:p-10">
      {slide.questionType === "rating" && (
        <div className="mb-5 flex justify-center gap-3">
          {[1, 2, 3, 4, 5].map((star) => (
            <Star key={star} filled className="h-14 w-14 lg:h-20 lg:w-20" />
          ))}
        </div>
      )}
      {slide.questionType === "number" && (
        <div className="mx-auto mb-6 max-w-3xl">
          <div className="relative h-4 rounded-full bg-brand-light">
            <span className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-brand bg-white shadow-soft" />
          </div>
          <div className="mt-3 flex justify-between text-3xl font-bold tabular-nums text-brand-dark lg:text-5xl">
            <span>{settings.numberMin}</span>
            <span>{settings.numberMax}</span>
          </div>
        </div>
      )}
      {slide.questionType === "scale" && (
        <div className="mb-5">
          <div className="flex justify-center gap-2 lg:gap-3">
            {Array.from({ length: settings.scaleMax - settings.scaleMin + 1 }, (_, index) => (
              <span key={index} className="flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl bg-brand-light text-xl font-bold text-brand-dark lg:h-16 lg:text-3xl">
                {settings.scaleMin + index}
              </span>
            ))}
          </div>
          <ScaleLabels min={settings.scaleMin} max={settings.scaleMax} minLabel={settings.minLabel} maxLabel={settings.maxLabel} className="mt-3 text-xl lg:text-2xl" />
        </div>
      )}
      <p className="text-2xl font-medium text-gray-700 lg:text-3xl">
        {slide.questionType === "pin_on_image" && slide.images.length === 0
          ? "U otázky chybí obrázek, proto se neotevřela. Doplňte ho v úpravách hlasování."
          : describeSettings(slide.questionType, slide.settings, slide.options.length)}
      </p>
    </div>
  );
}

function QuestionSlide({ slide, moderatorToken, showResults }: { slide: ModeratorQuestionView; moderatorToken: string; showResults: boolean }) {
  const linkVisible = slide.link && (slide.status === "ended" || slide.link.showDuringVoting);
  // Víc obrázků (např. snímky k porovnání): obrázky přes celou šířku,
  // odpovědi pod nimi v řádku — ve sloupci vedle by byly obrázky malé.
  const stacked = slide.images.length > 1;
  const isPin = slide.questionType === "pin_on_image";
  // Výsledek „bodu v obrázku“ kreslí obrázek sám, podruhé ho neukazovat.
  const hasImages = slide.images.length > 0 && !(isPin && showResults);
  const columns = STACKED_OPTION_COLUMNS[slide.options.length] ?? 5;
  // Dva řádky odpovědí = menší obrázky, aby se vše vešlo i na 1280×720.
  const twoRows = Math.ceil(slide.options.length / columns) > 1;
  // Hodně odpovědí bez obrázku vedle: mřížka (otázka) a sloupce (výsledky), ať se vše vejde.
  const dense = slide.options.length >= 5;
  const wide = !hasImages || stacked;
  const answers = showResults ? (
    <>
      <SlideResults question={slide} moderatorToken={moderatorToken} columns={wide} />
      <FastestList fastest={slide.fastest} />
    </>
  ) : !hasOptions(slide.questionType) ? (
    <AnswerPrompt slide={slide} />
  ) : (
    <ol className={stacked ? `grid gap-3 sm:grid-cols-2 ${GRID_COLUMNS_CLASS[columns]}` : dense && !hasImages ? "grid gap-3 lg:grid-cols-2 lg:gap-4" : `flex flex-col ${dense ? "gap-2 lg:gap-3" : "gap-3 lg:gap-4"}`}>
      {slide.options.map((option, index) => (
        <li
          key={option.id}
          className={`flex items-center gap-4 rounded-2xl border-2 border-gray-200 bg-white/80 px-5 lg:px-6 ${(stacked && twoRows) || dense ? "py-2 lg:py-2.5" : "py-3 lg:py-4"}`}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-xl font-bold text-white lg:h-12 lg:w-12 lg:text-2xl">
            {/* U řazení bez písmen — pořadí na plátně není pořadí odpovědi. */}
            {slide.questionType === "ranking" ? "•" : LETTERS[index]}
          </span>
          <span
            className={`min-w-0 break-words text-2xl font-medium ${
              // Ve 4–5 sloupcích je odpověď úzká — menší písmo, ať se slova nelámou.
              stacked && columns >= 4 ? "xl:text-3xl" : hasImages ? (dense ? "lg:text-2xl" : "lg:text-3xl") : dense ? "lg:text-3xl" : "lg:text-4xl"
            }`}
          >
            {option.text}
          </span>
        </li>
      ))}
    </ol>
  );

  if (stacked) {
    return (
      <>
        <h1 className="text-3xl font-bold leading-tight lg:text-4xl xl:text-5xl">{slide.text}</h1>
        <div className="mt-4 flex flex-1 flex-col justify-center gap-5 lg:gap-6">
          <QuestionImages images={slide.images} fitHeight={showResults ? "min(36vh, 100vh - 34rem)" : twoRows ? "min(40vh, 100vh - 30rem)" : "min(50vh, 100vh - 24rem)"} priority />
          <div className="flex min-w-0 flex-col gap-4">
            {answers}
            {linkVisible && slide.link && <QuestionLink link={slide.link} large />}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className={`text-3xl font-bold leading-tight ${hasImages ? "lg:text-4xl xl:text-5xl" : "lg:text-5xl"}`}>{slide.text}</h1>
      <div
        className={`mt-5 flex-1 ${
          hasImages
            ? // S obrázkem: obrázek ~65 % šířky, odpovědi ~35 % (s výsledky
              // ~60/40 — pruhy a procenta potřebují víc místa). Výška obrázku
              // = zbytek obrazovky po hlavičce, nadpisu a patičce (max. 70vh).
              `grid items-center gap-6 lg:mt-4 lg:gap-8 ${
                showResults ? "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]"
              }`
            : "flex flex-col justify-center lg:mt-6"
        }`}
      >
        {hasImages && (
          <>
            <div className="lg:hidden">
              <QuestionImages images={slide.images} maxHeightClass="max-h-[55vh]" priority />
            </div>
            <div className="hidden lg:block">
              <QuestionImages images={slide.images} fitHeight="min(70vh, 100vh - 16rem)" priority />
            </div>
          </>
        )}

        <div className="flex min-w-0 flex-col gap-6">
          {slide.questionType !== "single" && hasOptions(slide.questionType) && !showResults && (
            <p className="text-xl text-gray-600 lg:text-2xl">{describeSettings(slide.questionType, slide.settings, slide.options.length)}</p>
          )}
          {answers}
          {linkVisible && slide.link && <QuestionLink link={slide.link} large />}
        </div>
      </div>
    </>
  );
}

/** Rozložení podle vyplněných polí: nadpis / nadpis + text / + obrázek / obrázek s nadpisem. */
function ContentSlide({ slide }: { slide: ModeratorQuestionView }) {
  const title = slide.text.trim();
  const body = slide.body?.trim() ?? "";
  const center = slide.textCenter;

  if (slide.images.length > 0 && !body) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        {title && <h1 className="text-center text-4xl font-bold leading-tight lg:text-6xl">{title}</h1>}
        <QuestionImages images={slide.images} fitHeight={title ? "min(68vh, 100vh - 18rem)" : "min(78vh, 100vh - 10rem)"} className="w-full" priority />
      </div>
    );
  }

  if (slide.images.length > 0) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-6">
        {title && <h1 className={`text-4xl font-bold leading-tight lg:text-5xl xl:text-6xl ${center ? "text-center" : ""}`}>{title}</h1>}
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <SlideBody text={body} center={center} className="text-2xl leading-snug text-gray-800 lg:text-3xl xl:text-4xl" />
          <QuestionImages images={slide.images} fitHeight="min(66vh, 100vh - 18rem)" priority />
        </div>
      </div>
    );
  }

  if (!body) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <h1 className="max-w-6xl text-center text-5xl font-bold leading-tight lg:text-7xl">{title}</h1>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-6 lg:gap-8">
      {title && <h1 className={`text-4xl font-bold leading-tight lg:text-6xl ${center ? "text-center" : ""}`}>{title}</h1>}
      <SlideBody text={body} center={center} className="text-2xl leading-snug text-gray-800 lg:text-4xl" />
    </div>
  );
}

function ResultsSlide({ slide, poll, moderatorToken }: { slide: ModeratorQuestionView; poll: ModeratorPollView; moderatorToken: string }) {
  const question = poll.questions.find((q) => q.id === slide.resultsQuestionId && q.kind === "question");
  const heading = slide.text.trim() || question?.text || "Výsledky";

  let content;
  if (!question) {
    content = <EmptyState title="Chybí otázka" message="Tento slajd nemá vybranou otázku. Vyberte ji v úpravách prezentace." />;
  } else if (question.status === "prepared") {
    content = <EmptyState title="Otázka zatím nezazněla" message="Výsledky se ukážou, až se na otázku odpovídá." />;
  } else if (question.totalVotes === 0) {
    content = <EmptyState title="Zatím bez odpovědí" message="Na tuto otázku nikdo neodpověděl." />;
  } else {
    content = (
      <div className="flex flex-col gap-4">
        <SlideResults question={question} moderatorToken={moderatorToken} columns />
        <FastestList fastest={question.fastest} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6">
      <div>
        <p className="text-lg font-semibold uppercase tracking-wide text-brand lg:text-xl">Výsledky</p>
        <h1 className="mt-1 text-3xl font-bold leading-tight lg:text-5xl">{heading}</h1>
        {question && question.status !== "prepared" && (
          <p className="mt-2 text-xl text-gray-600 lg:text-2xl">
            {respondedLabel(question.totalVotes)}
            {question.status === "active" && " · odpovídání ještě běží"}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center">{content}</div>
    </div>
  );
}

/** Bonus za rychlost: kdo odpověděl správně nejrychleji (jen po uzavření otázky). */
function FastestList({ fastest }: { fastest: ModeratorQuestionView["fastest"] }) {
  if (!fastest || fastest.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-lg text-gray-700 lg:text-2xl">
      <span className="font-semibold text-amber-700">⚡ Nejrychlejší správně:</span>
      {fastest.map((entry, index) => (
        <span key={index}>
          {index + 1}. <span className="font-semibold text-gray-900">{entry.label}</span>{" "}
          <span className="text-amber-700">+{entry.bonus}</span>
        </span>
      ))}
    </p>
  );
}

function LeaderboardSlide({ slide, page }: { slide: ModeratorQuestionView; page: number }) {
  const board = slide.leaderboard;
  const heading = slide.text.trim() || "Průběžné pořadí";
  const entries = board?.entries.slice(page * LIMITS.LEADERBOARD_PAGE_SIZE, (page + 1) * LIMITS.LEADERBOARD_PAGE_SIZE) ?? [];
  const rest = (board?.entries.length ?? 0) - (page + 1) * LIMITS.LEADERBOARD_PAGE_SIZE;

  let content;
  if (!board || board.scoredQuestionsTotal === 0) {
    content = <EmptyState title="Bez bodovaných otázek" message="Před tímto slajdem není žádná otázka se správnou odpovědí, body se nepočítají." />;
  } else if (board.entries.length === 0) {
    content = <EmptyState title="Zatím nikdo neodpověděl" message="Pořadí se ukáže, jakmile účastníci odpovědí na bodované otázky." />;
  } else {
    content = (
      // Velikost řádků podle výšky obrazovky — prvních 10 míst se vejde
      // bez posouvání i na projektor 1280×720.
      <ol className="grid gap-[0.8vh] text-[clamp(1.25rem,3.4vh,2.25rem)]">
        {entries.map((entry) => (
          <li
            key={`${entry.rank}-${entry.label}`}
            className={`flex items-center gap-4 rounded-2xl px-5 py-[0.6vh] leading-tight lg:px-6 ${entry.rank <= 3 ? "bg-brand-light" : "bg-gray-50"}`}
          >
            <span className="w-[4.2em] shrink-0 font-bold text-brand-dark">
              {entry.rank}.{entry.tied && <span className="ml-1 align-middle text-[0.5em] font-semibold text-gray-500">shoda</span>}
            </span>
            <span className="min-w-0 flex-1 truncate font-semibold">{entry.label}</span>
            <span className="shrink-0 font-bold tabular-nums">
              {entry.points} <span className="text-[0.65em] font-medium text-gray-500">b.</span>
            </span>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-[1.5vh]">
      <div>
        <h1 className="text-[clamp(2rem,6.5vh,3.75rem)] font-bold leading-tight">{heading}</h1>
        {board && board.scoredQuestionsTotal > 0 && (
          <p className="mt-1 text-[clamp(1rem,2.4vh,1.5rem)] text-gray-600">
            Bodované otázky: {board.scoredQuestions} z {board.scoredQuestionsTotal} · max. {board.maxPoints} b.
            {board.entries.length > LIMITS.LEADERBOARD_PAGE_SIZE && ` · účastníků: ${board.entries.length}`}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center">{content}</div>
      {rest > 0 && <p className="text-center text-lg text-gray-500">… a dalších {rest} účastníků</p>}
    </div>
  );
}

function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="mx-auto max-w-3xl rounded-3xl border-2 border-dashed border-gray-200 px-8 py-10 text-center">
      <p className="text-3xl font-bold text-gray-800 lg:text-4xl">{title}</p>
      <p className="mt-3 text-xl text-gray-600 lg:text-2xl">{message}</p>
    </div>
  );
}
