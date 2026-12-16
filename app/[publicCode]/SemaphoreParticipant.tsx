"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Logo from "../../components/Logo.tsx";
import { usePolling } from "../../lib/use-polling.ts";
import { getOrCreateParticipantId } from "../../lib/participant-id.ts";
import { LIMITS } from "../../lib/polls/limits.ts";
import { SEMAPHORE_STATES } from "../../lib/polls/semaphore-states.ts";
import type { PublicPollView } from "../../lib/polls/types.ts";

const TTL_MS = LIMITS.SEMAPHORE_REACTION_TTL_SECONDS * 1000;

/**
 * Posluchač Hlasovacího semaforu: tři velká tlačítka. Jedna aktuální
 * reakce — další klepnutí ji změní nebo obnoví. Bez obnovení po 60 s
 * vyprší (server ji přestane počítat; tady jen ukazujeme, kolik zbývá).
 */
export default function SemaphoreParticipant({ publicCode }: { publicCode: string }) {
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [mine, setMine] = useState<{ runId: string | null; optionId: number; at: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => setParticipantId(getOrCreateParticipantId()), []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch(`/api/polls/public/${publicCode}`, { signal, cache: "no-store" });
      if (response.status === 404) return { poll: null };
      if (!response.ok) throw new Error("Nepodařilo se načíst semafor.");
      return { poll: (await response.json()) as PublicPollView };
    },
    [publicCode]
  );
  const { data: loaded, error: loadError, refresh } = usePolling(fetcher);
  const data = loaded?.poll;

  const running = data?.semaphore?.running === true && data.activeQuestion !== null;
  const runId = data?.semaphore?.runId ?? null;
  // Nové spuštění = čisté reakce (server je smazal) — i tady zapomenout.
  const current = mine && mine.runId === runId && now - mine.at < TTL_MS ? mine : null;

  async function react(optionId: number) {
    if (!data?.activeQuestion || !participantId || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/public/${publicCode}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: data.activeQuestion.id, optionId, participantId }),
      });
      if (response.ok) {
        setMine({ runId, optionId, at: Date.now() });
        setNow(Date.now());
      } else {
        const body = await response.json().catch(() => ({}));
        setError(response.status === 409 ? "Semafor už není spuštěný." : (body.error ?? "Reakci se nepodařilo odeslat."));
        refresh();
      }
    } catch {
      setError("Reakci se nepodařilo odeslat. Zkontrolujte připojení.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-4 py-6">
      <Link href="/" className="inline-flex self-center rounded-lg hover:opacity-80">
        <Logo />
      </Link>
      <h1 className="mt-6 text-center text-2xl font-bold text-gray-900">Hlasovací semafor</h1>

      {!loaded ? null : !data ? (
        <p className="mt-8 text-center text-gray-600">Semafor nenalezen.</p>
      ) : !running ? (
        <div className="mt-8 rounded-3xl border border-gray-200 bg-white p-6 text-center shadow-soft">
          <p className="text-lg font-semibold text-gray-900">Semafor teď není spuštěný.</p>
          <p className="mt-2 text-gray-600">Až ho lektor spustí, objeví se tu tlačítka. Stránku nechte otevřenou.</p>
        </div>
      ) : (
        <>
          <p className="mt-2 text-center text-gray-600">Jak stíháte výklad?</p>
          <div className="mt-6 flex flex-col gap-4">
            {data.activeQuestion!.options.map((option, index) => {
              const state = SEMAPHORE_STATES[index];
              if (!state) return null;
              const selected = current?.optionId === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={sending || !participantId}
                  aria-pressed={selected}
                  onClick={() => react(option.id)}
                  className={`min-h-[96px] rounded-3xl text-2xl font-bold shadow-soft transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/40 disabled:opacity-70 ${state.button} ${
                    selected ? "ring-4 ring-gray-900 ring-offset-2" : ""
                  }`}
                >
                  {selected ? "✓ " : ""}
                  {option.text}
                </button>
              );
            })}
          </div>
          <p className="mt-6 text-center text-sm text-gray-600">
            {current
              ? `Vaše reakce platí ještě ${Math.max(1, Math.ceil((TTL_MS - (now - current.at)) / 1000))} s. Klepnutím ji obnovíte nebo změníte.`
              : `Reakce platí ${LIMITS.SEMAPHORE_REACTION_TTL_SECONDS} sekund. Pak ji klepnutím obnovte.`}
          </p>
          {/* Čtečce jen změna stavu, ne odpočet každou sekundu. */}
          <p role="status" className="sr-only">
            {current ? "Reakce odeslána." : ""}
          </p>
        </>
      )}
      {(error || loadError) && <p role="alert" className="mt-4 text-center text-sm font-semibold text-red-700">{error ?? loadError}</p>}
    </main>
  );
}
