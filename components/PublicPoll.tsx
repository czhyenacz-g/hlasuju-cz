"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QuestionImages } from "./QuestionImage.tsx";
import QuestionLink from "./QuestionLink.tsx";
import AnswerForm from "./question-types/AnswerForm.tsx";
import QuestionResults from "./question-types/QuestionResults.tsx";
import { getPersistentParticipantId } from "../lib/participant-id.ts";
import { sendVote, UNKNOWN_VOTE_MESSAGE, VOTE_TIMEOUT_MS } from "../lib/send-vote.ts";
import { formatClosingDay } from "../lib/polls/closing-date.ts";
import { EMBED_HEIGHT_MESSAGE } from "../lib/polls/embed.ts";
import { countLabel } from "../lib/polls/question-types/catalog.ts";
import type { Answer, FinalResultsView, PublicPollView } from "../lib/polls/types.ts";

type State =
  | { kind: "loading" }
  | { kind: "no_storage" }
  | { kind: "error"; message: string }
  | { kind: "question"; poll: PublicPollView }
  /** Hlas je uložený, jen se nepovedlo načíst výsledky. */
  | { kind: "stored" }
  | { kind: "results"; results: FinalResultsView };

/**
 * Veřejná anketa (režim self_service) — samostatná stránka /<kód> i widget
 * /embed/<kód>. Bez pollingu: stav se načte jednou, po hlasu se načtou
 * výsledky (ty server vydá jen tomu, kdo už hlasoval, nebo po ukončení).
 * Hlasuje se přes stejný endpoint a se stejnou ochranou jako živé hlasování.
 */
export default function PublicPoll({ publicCode, embed = false }: { publicCode: string; embed?: boolean }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [voting, setVoting] = useState(false);
  const votingRef = useRef(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Widget ve vloženém iframe hlásí stránce svou výšku (jen číslo, žádná
  // data ankety) — přiložený skript v kódu pro vložení podle ní upraví
  // iframe, aby nebyl oříznutý ani zbytečně vysoký (lib/polls/embed.ts).
  useEffect(() => {
    const root = rootRef.current;
    if (!embed || !root || window.parent === window || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const report = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height === last) return;
      last = height;
      window.parent.postMessage({ type: EMBED_HEIGHT_MESSAGE, code: publicCode, height }, "*");
    };
    const observer = new ResizeObserver(report);
    observer.observe(root);
    report();
    return () => observer.disconnect();
  }, [embed, publicCode]);

  /** true = výsledky jsou k dispozici (účastník už hlasoval, nebo je konec). */
  const loadResults = useCallback(
    async (id: string) => {
      try {
        const response = await fetch(`/api/polls/public/${publicCode}/final-results?participantId=${encodeURIComponent(id)}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(VOTE_TIMEOUT_MS),
        });
        if (!response.ok) return false;
        setState({ kind: "results", results: await response.json() });
        return true;
      } catch {
        return false;
      }
    },
    [publicCode]
  );

  const load = useCallback(
    async (id: string) => {
      try {
        const results = await fetch(`/api/polls/public/${publicCode}/final-results?participantId=${encodeURIComponent(id)}`, { cache: "no-store" });
        if (results.ok) {
          setState({ kind: "results", results: await results.json() });
          return;
        }
        if (results.status === 404) {
          setState({ kind: "error", message: "Anketa neexistuje nebo už vypršela." });
          return;
        }
        const view = await fetch(`/api/polls/public/${publicCode}`);
        if (!view.ok) throw new Error();
        setState({ kind: "question", poll: await view.json() });
      } catch {
        // Rozdělanou odpověď, potvrzení hlasu ani výsledky chyba načtení nesmaže.
        setState((current) =>
          current.kind === "loading" || current.kind === "error" ? { kind: "error", message: "Anketu se nepodařilo načíst. Zkuste to prosím znovu." } : current
        );
      }
    },
    [publicCode]
  );

  useEffect(() => {
    const id = getPersistentParticipantId();
    if (!id) {
      setState({ kind: "no_storage" });
      return;
    }
    setParticipantId(id);
    void load(id);
  }, [load]);

  async function vote(questionId: number, answer: Answer) {
    // Ref, ne stav: druhé klepnutí může přijít dřív než překreslení.
    if (!participantId || votingRef.current) return;
    votingRef.current = true;
    setVoting(true);
    setVoteError(null);
    const result = await sendVote(publicCode, { questionId, answer, participantId });
    if (result.kind === "stored") {
      setState({ kind: "stored" });
      await loadResults(participantId);
    } else if (result.kind === "unknown") {
      setVoteError(UNKNOWN_VOTE_MESSAGE);
      // Možná dorazil: výsledky server vydá jen tomu, kdo už hlasoval.
      if (await loadResults(participantId)) setVoteError(null);
    } else {
      setVoteError(result.status === 429 ? "Z tohoto připojení už přišlo příliš mnoho hlasů. Zkuste to později." : (result.message ?? "Hlas se nepodařilo odeslat."));
      if (result.status === 409 || result.status === 400) await load(participantId);
    }
    votingRef.current = false;
    setVoting(false);
  }

  // Relativně = na doméně widgetu (hlasuju.cz), v nové záložce už první strana.
  const standaloneUrl = `/${publicCode}`;

  return (
    <div ref={rootRef} className={embed ? "flex flex-col p-4" : "w-full"}>
      <div className="flex-1">
        {state.kind === "loading" && <p className="py-8 text-center text-gray-500">Načítám anketu…</p>}

        {state.kind === "error" && <p className="py-8 text-center text-gray-700">{state.message}</p>}

        {state.kind === "no_storage" && (
          <div className="py-6 text-center">
            <p className="text-gray-800">Váš prohlížeč v tomto vloženém okně neumožňuje hlasovat (blokuje ukládání dat).</p>
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener"
              className="mt-4 inline-block rounded-2xl bg-brand px-5 py-3 font-semibold text-white hover:bg-brand-dark"
            >
              Hlasovat na hlasuju.cz ↗
            </a>
          </div>
        )}

        {state.kind === "question" && <QuestionStep poll={state.poll} embed={embed} voting={voting} onVote={vote} />}

        {state.kind === "stored" && (
          <div className="py-6 text-center">
            <p className="rounded-xl bg-pastel-green px-4 py-2.5 text-sm font-semibold text-emerald-800">✓ Děkujeme, váš hlas je započítaný.</p>
            <p className="mt-3 text-sm text-gray-700">Výsledky se teď nepodařilo načíst.</p>
            <button type="button" onClick={() => participantId && loadResults(participantId)} className="mt-2 min-h-[44px] font-semibold text-brand hover:underline">
              Načíst výsledky
            </button>
          </div>
        )}

        {state.kind === "results" && <ResultsStep results={state.results} publicCode={publicCode} participantId={participantId} embed={embed} onRefresh={() => participantId && load(participantId)} />}

        {voteError && (
          <p role="alert" className="mt-4 text-center text-sm text-red-700">
            {voteError}
          </p>
        )}
      </div>

      {embed && (
        <p className="mt-3 text-right text-xs text-gray-400">
          {/* Relativně = doména widgetu (hlasuju.cz), otevře se v nové záložce. */}
          <a href="/ankety" target="_blank" rel="noopener" className="hover:text-brand hover:underline">
            Vytvořeno na Hlasuju.cz
          </a>
        </p>
      )}
    </div>
  );
}

function QuestionStep({
  poll,
  embed,
  voting,
  onVote,
}: {
  poll: PublicPollView;
  embed: boolean;
  voting: boolean;
  onVote: (questionId: number, answer: Answer) => void;
}) {
  const question = poll.activeQuestion;
  if (poll.pollStatus !== "active" || !question) {
    return <p className="py-8 text-center text-gray-700">Hlasování v této anketě už skončilo.</p>;
  }
  const Heading = embed ? "h2" : "h1";
  return (
    <div>
      {poll.title && <p className="text-sm font-semibold text-brand">{poll.title}</p>}
      <Heading className={`mt-1 font-bold text-gray-900 ${embed ? "text-xl" : "text-2xl sm:text-3xl"}`}>{question.text}</Heading>
      {question.questionType !== "pin_on_image" && question.images.length > 0 && (
        <QuestionImages images={question.images} maxHeightClass={embed ? "max-h-48" : "max-h-[32vh] sm:max-h-[40vh]"} className="mt-4" priority={!embed} />
      )}
      <div className="mt-5">
        <AnswerForm key={question.id} question={question} disabled={voting} compact={embed} onSubmit={(answer) => onVote(question.id, answer)} />
      </div>
      {question.link && <QuestionLink link={question.link} className="mt-4" />}
      <p className="mt-4 text-xs text-gray-500">
        Veřejná internetová anketa, ne reprezentativní průzkum. Hlasovat můžete jednou, anonymně; výsledky uvidíte hned po odeslání.
        {poll.closesAt && ` Hlasování končí ${formatClosingDay(poll.closesAt)}.`}
      </p>
    </div>
  );
}

function ResultsStep({
  results,
  publicCode,
  participantId,
  embed,
  onRefresh,
}: {
  results: FinalResultsView;
  publicCode: string;
  participantId: string | null;
  embed: boolean;
  onRefresh: () => void;
}) {
  const question = results.questions[0];
  if (!question) return <p className="py-8 text-center text-gray-700">Anketa nemá žádné výsledky.</p>;
  const closed = results.pollStatus === "closed";
  const Heading = embed ? "h2" : "h1";
  return (
    <div>
      {results.title && <p className="text-sm font-semibold text-brand">{results.title}</p>}
      <Heading className={`mt-1 font-bold text-gray-900 ${embed ? "text-xl" : "text-2xl sm:text-3xl"}`}>{question.text}</Heading>
      {question.participantAnswer !== null && (
        <p className="mt-3 rounded-xl bg-pastel-green px-4 py-2.5 text-sm font-semibold text-emerald-800">✓ Děkujeme, váš hlas je započítaný.</p>
      )}
      {closed && <p className="mt-3 rounded-xl bg-pastel-blue px-4 py-2.5 text-sm text-gray-800">Anketa je ukončená, hlasovat už nelze.</p>}
      <div className="mt-4">
        <QuestionResults
          question={question}
          // Bez hlasu server výpis odpovědí nevydá, proto i s ID účastníka.
          answersBase={`/api/polls/public/${publicCode}/answers?participantId=${encodeURIComponent(participantId ?? "")}&`}
          myAnswer={question.participantAnswer}
          correctOptionId={closed ? question.correctOptionId : null}
          correctAnswer={closed ? question.correctAnswer : null}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
        <span>
          Celkem {countLabel(question.questionType, question.totalVotes)}
        </span>
        {!closed && (
          <button type="button" onClick={onRefresh} className="font-semibold text-brand hover:underline">
            Aktualizovat výsledky
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-gray-500">
        Orientační výsledky veřejné internetové ankety, nejde o reprezentativní průzkum.
        {!closed && results.closesAt && ` Hlasování končí ${formatClosingDay(results.closesAt)}.`}
      </p>
    </div>
  );
}
