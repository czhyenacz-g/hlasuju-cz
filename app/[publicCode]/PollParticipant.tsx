"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePolling } from "../../lib/use-polling.ts";
import { getOrCreateParticipantId } from "../../lib/participant-id.ts";
import { sendVote, UNKNOWN_VOTE_MESSAGE } from "../../lib/send-vote.ts";
import AlphegaAffiliateBanner from "../../components/AlphegaAffiliateBanner.tsx";
import { QuestionImages } from "../../components/QuestionImage.tsx";
import QuestionLink from "../../components/QuestionLink.tsx";
import AnswerForm from "../../components/question-types/AnswerForm.tsx";
import AnswerSummary from "../../components/question-types/AnswerSummary.tsx";
import QuestionResults from "../../components/question-types/QuestionResults.tsx";
import ShareButtons from "../../components/ShareButtons.tsx";
import { countLabel } from "../../lib/polls/question-types/catalog.ts";
import { correctAreaOf, correctOptionIdsOf, correctRangeOf, evaluateAnswer, isScored } from "../../lib/polls/question-types/correct.ts";
import { pinStyle } from "../../lib/polls/question-types/pins.ts";
import { LIMITS } from "../../lib/polls/limits.ts";
import type { Answer, FinalResultsView, PublicPollView } from "../../lib/polls/types.ts";

// Jmenovité hlasování: jméno potvrzené serverem si pamatujeme pro dané
// hlasování, aby se nezadávalo znovu (server ho stejně drží k participantId).
function nameStorageKey(publicCode: string) {
  return `hlasuju_name_${publicCode}`;
}

function readStoredName(publicCode: string): string | null {
  try {
    return window.localStorage.getItem(nameStorageKey(publicCode));
  } catch {
    return null;
  }
}

function storeName(publicCode: string, name: string | null) {
  try {
    if (name) window.localStorage.setItem(nameStorageKey(publicCode), name);
    else window.localStorage.removeItem(nameStorageKey(publicCode));
  } catch {
    // Bez localStorage se jméno jen zeptá znovu — server vrátí to uložené.
  }
}

// Odeslané odpovědi (ID otázky → odpověď) — po obnovení stránky se
// načtou ze serveru (jen vlastní, podle participantId), takže se účastníkovi
// u už zodpovězené otázky znovu neukáže formulář. Server má vlastní
// nezávislou ochranu (unique index), tohle je jen pro UX.
export default function PollParticipant({ publicCode }: { publicCode: string }) {
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [myVotes, setMyVotes] = useState<Record<string, Answer>>({});
  // Otázka, jejíž odpověď se právě odesílá — zaseknutý požadavek k jedné
  // otázce nesmí zamknout formulář té další.
  const [votingFor, setVotingFor] = useState<number | null>(null);
  const inFlightRef = useRef(new Set<number>());
  /** Otázka, u které platí dřívější odpověď, než jakou účastník poslal teď. */
  const [earlierFor, setEarlierFor] = useState<number | null>(null);
  /** `myVotes` odpovídá serveru — jinak netvrdit, že odpověď chybí. */
  const [synced, setSynced] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [participantName, setParticipantName] = useState<string | null>(null);

  // Hlasy odeslané z tohoto zařízení během běžícího načítání stavu — ty
  // odpověď serveru nesmí přepsat (mohla vzniknout dřív než zápis hlasu).
  const castDuringSyncRef = useRef<Record<string, Answer>>({});
  const syncControllerRef = useRef<AbortController | null>(null);

  /**
   * Srovná vlastní hlasy a jméno se serverem (zdroj pravdy). Volá se po
   * načtení stránky, při každé změně slajdu a po návratu do aplikace —
   * moderátor mohl prezentaci vynulovat („Znovu od začátku“,
   * reset-poll.ts), pak tu nesmí zůstat starý „Hlas byl zaznamenán“.
   */
  const syncWithServer = useCallback(
    (id: string) => {
      syncControllerRef.current?.abort();
      const controller = new AbortController();
      syncControllerRef.current = controller;
      castDuringSyncRef.current = {};
      fetch(`/api/polls/public/${publicCode}/participant?participantId=${encodeURIComponent(id)}`, { signal: controller.signal, cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error();
          return response.json();
        })
        .then((state: { name: string | null; answers: Record<string, Answer> }) => {
          if (controller.signal.aborted) return;
          setMyVotes({ ...state.answers, ...castDuringSyncRef.current });
          setSynced(true);
          if (state.name) {
            storeName(publicCode, state.name);
            setParticipantName(state.name);
          } else {
            // Server jméno nezná (vynulováno / smazáno) — zeptat se znovu.
            storeName(publicCode, null);
            setParticipantName(null);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSynced(false);
        });
    },
    [publicCode]
  );

  useEffect(() => {
    const id = getOrCreateParticipantId();
    setParticipantId(id);
    setParticipantName(readStoredName(publicCode));
    syncWithServer(id);
    // Telefon mohl spát (polling stál) a mezitím se prezentace vynulovala.
    const onVisible = () => {
      if (document.visibilityState === "visible") syncWithServer(id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      syncControllerRef.current?.abort();
    };
  }, [publicCode, syncWithServer]);

  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch(`/api/polls/public/${publicCode}`, { signal, cache: "no-store" });
      if (response.status === 404) return { notFound: true as const };
      if (!response.ok) throw new Error("Nepodařilo se načíst hlasování.");
      const data: PublicPollView = await response.json();
      return { notFound: false as const, poll: data };
    },
    [publicCode]
  );

  const { data, error, refresh } = usePolling(fetcher);

  const activeQuestion = data && !data.notFound ? data.poll.activeQuestion : null;
  const closedQuestion = data && !data.notFound ? data.poll.closedQuestion : null;
  const slide = data && !data.notFound ? (data.poll.slide ?? null) : null;

  // Nové spuštění téže otázky (po „Znovu od začátku“) má jiný čas otevření.
  const activeKey = activeQuestion ? `${activeQuestion.id}@${activeQuestion.openedAt ?? ""}` : null;
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;

  // Chybová hláška patří jen k otázce, u které vznikla.
  useEffect(() => {
    setVoteError(null);
    setEarlierFor(null);
  }, [activeKey]);

  // Při každé změně slajdu srovnat stav se serverem (viz syncWithServer).
  const activeSlideKey = data && !data.notFound ? `${data.poll.pollStatus}:${activeKey}:${slide?.kind ?? ""}:${closedQuestion?.id ?? ""}` : null;
  const lastSyncedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!participantId || activeSlideKey === null) return;
    const previous = lastSyncedKeyRef.current;
    lastSyncedKeyRef.current = activeSlideKey;
    // První stav po načtení už pokrylo úvodní načtení.
    if (previous !== null && previous !== activeSlideKey) syncWithServer(participantId);
  }, [activeSlideKey, participantId, syncWithServer]);

  async function castVote(answer: Answer) {
    if (!activeQuestion || !participantId) return;
    const questionId = activeQuestion.id;
    // Ref, ne stav: druhé klepnutí může přijít dřív než překreslení.
    if (inFlightRef.current.has(questionId)) return;
    inFlightRef.current.add(questionId);
    const sentKey = activeKey;
    setVotingFor(questionId);
    setVoteError(null);
    const result = await sendVote(publicCode, { questionId, answer, participantId });
    inFlightRef.current.delete(questionId);
    setVotingFor((current) => (current === questionId ? null : current));
    // Mezitím mohla začít jiná otázka — hlášky ani odpověď k ní nepatří.
    const stillCurrent = activeKeyRef.current === sentKey;

    if (result.kind === "stored") {
      castDuringSyncRef.current[String(questionId)] = result.answer;
      // Vždy uložená odpověď (ta se počítá), ne ta právě odeslaná.
      setMyVotes((current) => ({ ...current, [String(questionId)]: result.answer }));
      if (result.earlier && stillCurrent) setEarlierFor(questionId);
      return;
    }
    if (result.kind === "unknown") {
      if (stillCurrent) setVoteError(UNKNOWN_VOTE_MESSAGE);
      // Možná dorazila: pak se místo formuláře ukáže potvrzení.
      syncWithServer(participantId);
      return;
    }
    if (result.status === 403) {
      // Server jméno nezná (např. jiné zařízení / smazaná data) — zeptat se znovu.
      storeName(publicCode, null);
      setParticipantName(null);
    }
    if (stillCurrent) setVoteError(result.message ?? "Hlas se nepodařilo zaznamenat. Zkuste to prosím znovu.");
    if (result.status === 409) refresh();
  }

  if (data?.notFound) {
    return (
      <StateScreen
        title="Hlasování nenalezeno"
        message="Zkontrolujte kód, nebo požádejte moderátora o nový odkaz. Hlasování mohlo taky vypršet."
      />
    );
  }

  if (!data && !error) {
    return <StateScreen title="Připojuji se…" message="Chvilku strpení." />;
  }

  if (data && !data.notFound && data.poll.pollStatus === "closed") {
    if (!participantId) {
      return <StateScreen title="Hlasování skončilo" message="Načítám výsledky…" />;
    }
    return <FinalResultsSection publicCode={publicCode} participantId={participantId} />;
  }

  if (data && !data.notFound && data.poll.requireParticipantName && !participantName && participantId) {
    return (
      <NameForm
        publicCode={publicCode}
        participantId={participantId}
        onRegistered={(name) => {
          storeName(publicCode, name);
          setParticipantName(name);
          setVoteError(null);
        }}
      />
    );
  }

  if (closedQuestion) {
    // Fáze vyhodnocení: moderátor otázku ukončil (nebo se promítají její
    // výsledky), další ještě nespustil. Teprve tady se odkrývá odkaz (může
    // obsahovat správnou odpověď).
    return (
      <StateScreen
        title="Hlasování u otázky skončilo"
        message={slide?.kind === "results" ? "Výsledky jsou na plátně." : "Čekáme na další otázku…"}
        showAd
      >
        <div className="mt-6 text-left">
          <p className="font-semibold text-gray-900">{closedQuestion.text}</p>
          {synced && votingFor !== closedQuestion.id && myVotes[String(closedQuestion.id)] === undefined && (
            <p className="mt-3 rounded-xl bg-pastel-blue px-4 py-3 text-sm text-gray-800">Na tuto otázku od vás nemáme odpověď.</p>
          )}
          {isScored(closedQuestion) && <AnswerEvaluation question={closedQuestion} myAnswer={myVotes[String(closedQuestion.id)] ?? null} />}
          {closedQuestion.link && <QuestionLink link={closedQuestion.link} className="mt-3" />}
        </div>
      </StateScreen>
    );
  }

  if (!activeQuestion) {
    // Obsahový slajd, žebříček nebo výsledky dosud nepoložené otázky:
    // žádný formulář, jen ať účastník sleduje plátno.
    if (slide) {
      return <StateScreen title="Prezentace pokračuje" message="Sledujte promítání." showAd />;
    }
    return (
      <StateScreen title="Jste připojeni" message="Čekáme na další otázku moderátora…" showAd />
    );
  }

  const myAnswer = myVotes[String(activeQuestion.id)];
  if (myAnswer !== undefined) {
    // Hlas je odeslaný, hlavní úkol dokončen -> compact banner je tu v
    // pořádku (viz zadání "zobraz ho ve chvíli, kdy uživatel odešle
    // odpověď"), nikdy ale nad/mezi otázkou a odpověďmi výš.
    return (
      <StateScreen title="✓ Hlas byl zaznamenán" message="Čekáme na další otázku…" showAd>
        <AnswerSummary questionType={activeQuestion.questionType} answer={myAnswer} options={activeQuestion.options} className="mt-4" />
        {earlierFor === activeQuestion.id && (
          <p role="status" className="mt-3 rounded-xl bg-pastel-blue px-4 py-3 text-sm text-gray-800">
            Vaši odpověď jsme přijali už při předchozím odeslání. Platí ta první, vidíte ji výše.
          </p>
        )}
      </StateScreen>
    );
  }

  // Obrázek smí zabrat jen část výšky displeje, aby odpovědi zůstaly
  // dosažitelné bez dlouhého scrollování; detail ukáže zvětšení (tap).
  return (
    // Bod v obrázku: obrázek je sama odpověď, dostane celou dostupnou šířku.
    // Obsah se nestředí svisle — hláška nebo tlačítko pod obrázkem by ho
    // jinak při označování posunuly pod prstem.
    <main className={`flex min-h-screen flex-col items-center px-4 py-6 sm:py-10 ${activeQuestion.questionType === "pin_on_image" ? "" : "justify-center"}`}>
      <div className={`w-full ${activeQuestion.questionType === "pin_on_image" ? "max-w-4xl" : "max-w-md"}`}>
        {activeQuestion.questionType !== "pin_on_image" && activeQuestion.images.length > 0 && (
          <QuestionImages images={activeQuestion.images} maxHeightClass="max-h-[32vh] sm:max-h-[40vh]" className="mb-5" priority />
        )}
        <h1 className="text-center text-2xl font-bold text-gray-900 sm:text-3xl">{activeQuestion.text}</h1>

        <div className="mt-6 sm:mt-8">
          <AnswerForm key={activeKey} question={activeQuestion} disabled={votingFor === activeQuestion.id || !participantId} onSubmit={castVote} />
        </div>

        {voteError && <p role="alert" className="mt-4 text-center text-sm text-red-600">{voteError}</p>}

        {activeQuestion.link && <QuestionLink link={activeQuestion.link} className="mt-6" />}
      </div>
    </main>
  );
}

// Vyhodnocení ukončené otázky se správnou odpovědí (bez počtů hlasů —
// ty účastník během hlasování neviděl ani dřív). ✓/× + text, ne jen barva.
function AnswerEvaluation({ question, myAnswer }: { question: NonNullable<PublicPollView["closedQuestion"]>; myAnswer: Answer | null }) {
  const scored = { ...question, optionIds: question.options.map((option) => option.id) };
  const verdict = myAnswer ? evaluateAnswer(scored, myAnswer) : null;
  const correctIds = correctOptionIdsOf(scored);
  const mine = myAnswer && "optionId" in myAnswer ? [myAnswer.optionId] : myAnswer && "optionIds" in myAnswer ? myAnswer.optionIds : [];
  const range = correctRangeOf(question.correctAnswer);
  const area = correctAreaOf(question.correctAnswer);
  const image = question.images[0];
  return (
    <>
      {verdict !== null && (
        <p className={`mt-4 rounded-xl px-4 py-3 font-semibold ${verdict ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
          {verdict ? "✓ Odpověděli jste správně." : "× Tentokrát to nevyšlo."}
        </p>
      )}
      {(question.questionType === "single" || question.questionType === "multiple") && (
        <ul className="mt-3 flex flex-col gap-2">
          {question.options.map((option) => {
            const correct = correctIds.includes(option.id);
            return (
              <li
                key={option.id}
                className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 ${correct ? "border-2 border-emerald-600 bg-emerald-50" : "border-red-200 bg-red-50/60"}`}
              >
                <span aria-hidden="true" className={`font-bold ${correct ? "text-emerald-700" : "text-red-700"}`}>
                  {correct ? "✓" : "×"}
                </span>
                <span className={correct ? "font-semibold text-gray-900" : "text-gray-800"}>{option.text}</span>
                <span className="sr-only">{correct ? "(správná odpověď)" : "(nesprávná odpověď)"}</span>
                {mine.includes(option.id) && <span className="ml-auto text-xs font-semibold text-gray-600">Vaše odpověď</span>}
              </li>
            );
          })}
        </ul>
      )}
      {question.questionType === "ranking" && (
        <div className="mt-3 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-4 py-3">
          <p className="font-semibold text-emerald-800">✓ Správné pořadí</p>
          <ol className="mt-1 list-decimal pl-6 font-semibold text-gray-900">
            {question.options.map((option) => (
              <li key={option.id}>{option.text}</li>
            ))}
          </ol>
        </div>
      )}
      {question.questionType === "number" && range && (
        <p className="mt-3 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-4 py-3 text-gray-900">
          <span className="font-semibold text-emerald-800">✓ Správná odpověď: {range.min === range.max ? range.min : `${range.min}–${range.max}`}</span>
          {myAnswer && "value" in myAnswer && <span className="block text-sm text-gray-700">Vaše odpověď: {myAnswer.value}</span>}
        </p>
      )}
      {question.questionType === "pin_on_image" && area && image && (
        <div className="mt-3">
          <p className="mb-1.5 text-sm font-semibold text-emerald-800">✓ Správná oblast je vyznačená zeleně.</p>
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- viz components/QuestionImage.tsx */}
            <img src={image.url} alt={image.alt || "Obrázek k otázce"} width={image.width} height={image.height} className="block h-auto w-full rounded-xl" />
            <span
              aria-hidden="true"
              className="absolute rounded border-[3px] border-dashed border-emerald-600 bg-emerald-400/20"
              style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }}
            />
            {myAnswer &&
              "points" in myAnswer &&
              myAnswer.points.map((point, index) => (
                <span
                  key={index}
                  aria-hidden="true"
                  style={pinStyle(point)}
                  className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand shadow-[0_0_0_1px_#293244]"
                />
              ))}
          </div>
          {myAnswer && "points" in myAnswer && <p className="mt-1 text-xs text-gray-600">Fialová tečka je vaše odpověď.</p>}
        </div>
      )}
    </>
  );
}

// Jmenovité hlasování: jméno/přezdívka jednou za hlasování. Jasně
// řekne, že moderátor uvidí jméno i odpovědi (zadání), a jak dlouho se drží.
function NameForm({
  publicCode,
  participantId,
  onRegistered,
}: {
  publicCode: string;
  participantId: string;
  onRegistered: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Zadejte jméno nebo přezdívku.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/public/${publicCode}/participant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId, name }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error ?? "Jméno se nepodařilo uložit.");
        return;
      }
      onRegistered(body.name);
    } catch {
      setError("Jméno se nepodařilo uložit. Zkontrolujte připojení.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-gray-200 bg-white p-6 shadow-soft sm:p-8">
        <h1 className="text-2xl font-bold text-gray-900">Jak se jmenujete?</h1>
        <p className="mt-3 rounded-xl bg-pastel-blue px-4 py-3 text-sm text-gray-800">
          V tomto hlasování moderátor uvidí vaše jméno nebo přezdívku a jednotlivé odpovědi.
        </p>
        <label className="mt-5 flex flex-col gap-1.5">
          <span className="text-sm font-medium text-gray-700">Jméno nebo přezdívka</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={LIMITS.MAX_PARTICIPANT_NAME_LENGTH}
            autoComplete="nickname"
            autoFocus
            className="rounded-2xl border-2 border-gray-200 bg-cream px-4 py-3 text-lg text-gray-900 focus:border-brand focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand/15"
          />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="mt-4 min-h-[56px] w-full rounded-2xl bg-brand px-6 py-3 text-lg font-semibold text-white shadow-soft transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 disabled:opacity-60"
        >
          {pending ? "Ukládám…" : "Pokračovat"}
        </button>
        <p className="mt-4 text-xs text-gray-500">
          Nemusíte uvádět skutečné jméno. Jméno vidí jen moderátor tohoto hlasování, ostatní účastníci ne. Smaže se 7 dní po skončení platnosti hlasování
          (nejpozději {LIMITS.POLL_TTL_DAYS + 7} dní po jeho posledním použití).
        </p>
      </form>
    </main>
  );
}

function StateScreen({
  title,
  message,
  showAd = false,
  children,
}: {
  title: string;
  message: string;
  showAd?: boolean;
  children?: ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 text-center">
      <div className="w-full max-w-sm">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-soft sm:p-8">
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          <p className="mt-3 text-gray-600">{message}</p>
          {children}
        </div>
        {showAd && (
          <div className="mt-10">
            <AlphegaAffiliateBanner variant="compact" />
          </div>
        )}
      </div>
    </main>
  );
}

// Jednorázový fetch (ne polling) — jakmile je poll uzavřený, hlasy se
// už nemění (cast-vote odmítá hlasy mimo status "active"), takže
// opakované dotazování by bylo zbytečné.
function FinalResultsSection({ publicCode, participantId }: { publicCode: string; participantId: string }) {
  const [data, setData] = useState<FinalResultsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/polls/public/${publicCode}/final-results?participantId=${encodeURIComponent(participantId)}`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Nepodařilo se načíst výsledky.");
        return response.json();
      })
      .then((result: FinalResultsView) => setData(result))
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError("Nepodařilo se načíst výsledky.");
        }
      });
    return () => controller.abort();
  }, [publicCode, participantId]);

  if (error) {
    return <StateScreen title="Hlasování skončilo" message={error} />;
  }

  if (!data) {
    return <StateScreen title="Hlasování skončilo" message="Načítám výsledky…" />;
  }

  return (
    <main className={`mx-auto min-h-screen px-4 py-10 ${data.questions.some((q) => q.questionType === "pin_on_image") ? "max-w-3xl" : "max-w-md"}`}>
      <h1 className="text-center text-3xl font-bold text-gray-900">Hlasování skončilo</h1>
      {data.title && <p className="mt-2 text-center text-lg text-gray-600">{data.title}</p>}

      <div className="mt-8 flex flex-col gap-5">
        {data.questions.map((q, index) => (
          <section key={q.id} className="rounded-3xl border border-gray-200 bg-white p-5 shadow-soft">
            <h2 className="text-xl font-bold text-gray-900">
              {index + 1}. {q.text}
            </h2>
            <p className="mt-1 text-sm text-gray-500">{countLabel(q.questionType, q.totalVotes)}</p>
            {q.participantAnswer === null && (
              <p className="mt-2 text-sm text-gray-500">Na tuto otázku jste nehlasoval/a.</p>
            )}
            {q.questionType !== "pin_on_image" && q.images.length > 0 && (
              <div className="mt-3">
                <QuestionImages images={q.images} maxHeightClass="max-h-56" />
              </div>
            )}
            <div className="mt-4">
              <QuestionResults
                question={q}
                answersBase={`/api/polls/public/${publicCode}/answers?`}
                myAnswer={q.participantAnswer}
                correctOptionId={q.correctOptionId}
                correctAnswer={q.correctAnswer}
              />
            </div>
            {q.participantAnswer && (q.questionType === "open" || q.questionType === "ranking") && (
              <AnswerSummary questionType={q.questionType} answer={q.participantAnswer} options={q.options} className="mt-4" />
            )}
            {q.link && <QuestionLink link={q.link} className="mt-3" />}
          </section>
        ))}
      </div>

      <div className="mt-8">
        <ShareButtons url={`${window.location.origin}/${publicCode}`} text={data.title ? `Výsledky: ${data.title}` : "Výsledky hlasování"} compact />
      </div>

      <div className="mt-12">
        <AlphegaAffiliateBanner variant="standard" />
      </div>
    </main>
  );
}
