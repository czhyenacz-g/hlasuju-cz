"use client";

import { useCallback, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import QrCode from "../../../components/QrCode.tsx";
import { usePolling } from "../../../lib/use-polling.ts";
import { useWakeLock } from "../../../lib/use-wake-lock.ts";
import { LIMITS } from "../../../lib/polls/limits.ts";
import { formatPublicCode, SEMAPHORE_STATES } from "../../../lib/polls/semaphore-states.ts";

type SemaphoreView = { publicCode: string; running: boolean; counts: Record<string, number> };

/**
 * Obrazovka lektora: jediný slajd s QR kódem a semaforem s počty platných
 * reakcí. Stejná stránka funguje na projektoru (nejdřív kvůli připojení)
 * i na mobilu / druhém monitoru — odkaz jde otevřít na více zařízeních.
 */
export default function SemaphoreConsole({ moderatorToken, siteUrl }: { moderatorToken: string; siteUrl: string }) {
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch(`/api/polls/moderator/${moderatorToken}/semaphore`, { signal, cache: "no-store" });
      if (response.status === 404) return { view: null };
      if (!response.ok) throw new Error("Nepodařilo se načíst semafor.");
      return { view: (await response.json()) as SemaphoreView };
    },
    [moderatorToken]
  );
  const { data, error, refresh } = usePolling(fetcher);
  const view = data?.view;
  useWakeLock(view?.running === true);

  async function setRunning(running: boolean) {
    setPending(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/polls/moderator/${moderatorToken}/semaphore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ running }),
      });
      if (!response.ok) setActionError("Akce se nepodařila. Zkuste to znovu.");
    } catch {
      setActionError("Akce se nepodařila. Zkontrolujte připojení.");
    } finally {
      setPending(false);
      refresh();
    }
  }

  if (!data) return <main className="min-h-screen" />;
  if (!view) return <main className="flex min-h-screen items-center justify-center p-6 text-gray-600">Semafor nenalezen.</main>;

  const publicUrl = `${siteUrl}/${view.publicCode}`;

  function downloadQr() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `semafor-qr-${view!.publicCode}.png`;
    link.click();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const buttonClass =
    "inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 hover:border-brand/40 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20";

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-4 lg:px-8 lg:py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900 lg:text-3xl">Hlasovací semafor</h1>
        <div className="flex items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${view.running ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>
            {view.running ? "● Spuštěno" : "Neběží"}
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={() => setRunning(!view.running)}
            className={`inline-flex min-h-[48px] items-center rounded-2xl px-6 text-base font-semibold shadow-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 disabled:opacity-60 ${
              view.running ? "border-2 border-gray-300 bg-white text-gray-800 hover:border-gray-400" : "bg-brand text-white hover:bg-brand-dark"
            }`}
          >
            {view.running ? "Ukončit" : "Spustit"}
          </button>
        </div>
      </header>
      {(actionError || error) && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{actionError ?? error}</p>}

      <div className="mt-4 grid flex-1 items-center gap-6 lg:mt-8 lg:grid-cols-2 lg:gap-12">
        <section className="flex flex-col items-center text-center">
          <p className="text-lg text-gray-600 lg:text-2xl">
            Naskenujte QR nebo zadejte na <span className="font-bold text-gray-900">hlasuju.cz</span> kód
          </p>
          <p className="mt-1 text-4xl font-bold tracking-widest text-brand lg:text-6xl">{formatPublicCode(view.publicCode)}</p>
          <div className="mt-4 hidden lg:block">
            <QrCode value={publicUrl} size={300} />
          </div>
          <div className="mt-4 lg:hidden">
            <QrCode value={publicUrl} size={180} />
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={downloadQr} className={buttonClass}>
              Stáhnout QR (PNG)
            </button>
            <button type="button" onClick={copyLink} className={buttonClass}>
              {copied ? "Zkopírováno ✓" : "Kopírovat odkaz pro posluchače"}
            </button>
          </div>
          {/* Zdroj pro stažení: velký QR s okrajem (do slajdu i tisku). */}
          <QRCodeCanvas ref={canvasRef} value={publicUrl} size={1024} marginSize={4} level="M" className="hidden" aria-hidden="true" />
        </section>

        {/* Na telefonu jsou za běhu nejdřív počty, QR až pod nimi. */}
        <section
          aria-label="Reakce posluchačů"
          className={`rounded-3xl border border-gray-200 bg-white p-4 shadow-soft lg:p-8 ${view.running ? "order-first lg:order-none" : ""}`}
        >
          <ul className="flex flex-col gap-3 lg:gap-5">
            {SEMAPHORE_STATES.map((state) => (
              <li key={state.key} className="flex items-center gap-4 lg:gap-6">
                <span aria-hidden="true" className={`h-14 w-14 shrink-0 rounded-full lg:h-20 lg:w-20 ${state.light} ${view.running ? "" : "opacity-40"}`} />
                <span className="min-w-0 flex-1 text-2xl font-semibold text-gray-800 lg:text-3xl">{state.label}</span>
                <span className="min-w-[2ch] text-right text-4xl font-bold tabular-nums text-gray-900 lg:text-7xl">{view.counts[state.key] ?? 0}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-gray-500 lg:text-base">
            {view.running
              ? `Počty reakcí z posledních ${LIMITS.SEMAPHORE_REACTION_TTL_SECONDS} s. Kdo reakci neobnoví, nepočítá se.`
              : "Semafor neběží — posluchači zatím nemohou reagovat. Spuštěním začnete s čistými reakcemi."}
          </p>
        </section>
      </div>

      <p className="mt-6 text-center text-xs text-gray-500">
        Tuto stránku můžete otevřít i na mobilu nebo druhém monitoru. Odkaz z e-mailu nikomu nepřeposílejte — slouží k ovládání.
      </p>
    </main>
  );
}
