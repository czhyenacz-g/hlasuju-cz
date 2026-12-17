"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { QuestionImages } from "../../../components/QuestionImage.tsx";
import QuestionResults from "../../../components/question-types/QuestionResults.tsx";
import ShareButtons from "../../../components/ShareButtons.tsx";
import { formatClosingDay } from "../../../lib/polls/closing-date.ts";
import { EMBED_DEFAULT_HEIGHT, embedCode, embedIframe, readHeightMessage } from "../../../lib/polls/embed.ts";
import { browserStorage, rememberMyPoll } from "../../../lib/polls/my-polls.ts";
import { countLabel } from "../../../lib/polls/question-types/catalog.ts";
import type { ModeratorPollView } from "../../../lib/polls/types.ts";

// Správa veřejné ankety (režim self_service), dokud běží: výsledky,
// sdílení, kód pro web, úprava před prvním hlasem a ukončení. Po ukončení
// přebírá ModeratorFinalSummary (stejně jako u živého hlasování).
export default function SelfServiceConsole({
  poll,
  moderatorToken,
  pending,
  error,
  onEnd,
}: {
  poll: ModeratorPollView;
  moderatorToken: string;
  pending: boolean;
  error: string | null;
  onEnd: () => void;
}) {
  const [copied, setCopied] = useState<"code" | "iframe" | "link" | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [previewHeight, setPreviewHeight] = useState(EMBED_DEFAULT_HEIGHT);
  const previewRef = useRef<HTMLIFrameElement>(null);
  const question = poll.questions[0];
  const origin = typeof window !== "undefined" ? window.location.origin : "https://hlasuju.cz";
  const publicUrl = `${origin}/${poll.publicCode}`;
  const code = embedCode(origin, poll.publicCode);
  const iframeOnly = embedIframe(origin, poll.publicCode);

  // Přehled „Vaše ankety“ na /ankety (jen tento prohlížeč).
  useEffect(() => {
    rememberMyPoll(browserStorage(), {
      publicCode: poll.publicCode,
      moderatorToken,
      question: question?.text ?? poll.title ?? "Anketa",
      createdAt: new Date().toISOString(),
    });
  }, [poll.publicCode, poll.title, moderatorToken, question?.text]);

  // Náhled je skutečný widget v iframe — stejná automatická výška jako na cizím webu.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== previewRef.current?.contentWindow) return;
      const height = readHeightMessage(event.data, poll.publicCode);
      if (height) setPreviewHeight(height);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [poll.publicCode]);

  async function copy(text: string, what: "code" | "iframe" | "link") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setCopyFailed(false);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  function end() {
    if (window.confirm("Ukončit anketu? Hlasovat už nepůjde (ani ve vloženém widgetu), výsledky zůstanou vidět. Tuto akci nelze vrátit.")) onEnd();
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10">
      <p className="text-sm font-semibold uppercase tracking-wide text-brand">Anketa na web · přijímá hlasy</p>
      <h1 className="mt-1 text-2xl font-bold text-gray-900 sm:text-3xl">{poll.title || question?.text || "Anketa"}</h1>

      {poll.closesAt && (
        <p className="mt-2 text-sm text-gray-600">Hlasování se automaticky ukončí po {formatClosingDay(poll.closesAt)}.</p>
      )}

      <section className="mt-6 rounded-3xl border border-gray-200 bg-white p-5 shadow-soft sm:p-6" aria-labelledby="vlozit-na-web">
        <h2 id="vlozit-na-web" className="text-sm font-semibold uppercase tracking-wide text-gray-500">
          Vložit na web
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          Zkopírujte kód a vložte ho do HTML stránky (ve WordPressu blok „Vlastní HTML“). Krátký skript za iframe přizpůsobí výšku ankety
          obsahu.
        </p>
        <textarea
          readOnly
          value={code}
          rows={5}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Kód pro vložení ankety na web"
          className="mt-3 w-full rounded-xl border-2 border-gray-200 bg-cream p-3 font-mono text-xs text-gray-800"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copy(code, "code")}
            className="min-h-[48px] rounded-xl bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            {copied === "code" ? "Zkopírováno ✓" : "Kopírovat kód"}
          </button>
          <button
            type="button"
            onClick={() => copy(iframeOnly, "iframe")}
            className="min-h-[48px] rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand"
          >
            {copied === "iframe" ? "Zkopírováno ✓" : "Jen iframe (bez skriptu)"}
          </button>
        </div>
        {copyFailed && <p className="mt-2 text-sm text-gray-600">Kopírování se nepovedlo — označte kód v poli výše a zkopírujte ho ručně.</p>}
        <p className="mt-2 text-xs text-gray-500">
          „Jen iframe“ použijte, pokud váš web skripty nepovolí. Anketa pak má pevnou výšku {EMBED_DEFAULT_HEIGHT} px a delší obsah se v ní
          posune; výšku můžete v kódu upravit.
        </p>

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-gray-500">Náhled</h3>
        <div className="mt-2 rounded-2xl border border-dashed border-gray-300 bg-cream/60 p-2 sm:p-3">
          <iframe
            ref={previewRef}
            src={`/embed/${poll.publicCode}`}
            title="Náhled ankety"
            style={{ height: previewHeight }}
            className="block w-full max-w-[640px] rounded-xl border-0 bg-white"
          />
        </div>
        <p className="mt-1 text-xs text-gray-500">Takhle anketu uvidí návštěvníci vašeho webu. Hlas odeslaný v náhledu se započítá.</p>

        <div className="mt-6 border-t border-gray-100 pt-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Veřejný odkaz</h2>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1 break-all rounded-xl bg-cream px-4 py-3 font-mono text-sm text-gray-800">{publicUrl}</p>
            <button
              type="button"
              onClick={() => copy(publicUrl, "link")}
              className="min-h-[48px] shrink-0 rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand"
            >
              {copied === "link" ? "Zkopírováno ✓" : "Kopírovat odkaz"}
            </button>
          </div>
          <div className="mt-3">
            <ShareButtons url={publicUrl} text={question?.text ?? "Anketa"} />
          </div>
          <p className="mt-3 text-xs text-gray-500">Při sdílení na Facebooku se zobrazí náhled s otázkou (bez výsledků a správné odpovědi).</p>
        </div>
      </section>

      {question && (
        <section className="mt-6 rounded-3xl border border-gray-200 bg-white p-5 shadow-soft sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-xl font-bold text-gray-900">{question.text}</h2>
            {question.totalVotes === 0 && (
              <Link
                href={`/m/${moderatorToken}/upravit`}
                className="rounded-xl border-2 border-gray-200 px-4 py-2 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand"
              >
                ✎ Upravit
              </Link>
            )}
          </div>
          {(question.questionType !== "pin_on_image" || question.totalVotes === 0) && question.images.length > 0 && (
            <div className="mt-3">
              <QuestionImages images={question.images} maxHeightClass="max-h-56" />
            </div>
          )}
          <div className="mt-4">
            <QuestionResults question={question} answersBase={`/api/polls/moderator/${moderatorToken}/answers?`} imageProxyBase={`/api/polls/moderator/${moderatorToken}/question-image?`} correctOptionId={question.correctOptionId} correctAnswer={question.correctAnswer} />
          </div>
          <p className="mt-2 text-sm text-gray-500">
            {countLabel(question.questionType, question.totalVotes)} · výsledky se obnovují samy
            {(question.correctOptionId !== null || question.correctAnswer !== null) && " · správnou odpověď uvidí hlasující až po ukončení ankety"}
          </p>
          {question.totalVotes > 0 && <p className="mt-1 text-xs text-gray-500">Po prvním hlasu už otázku ani odpovědi nejde měnit.</p>}
          <a
            href={`/api/polls/moderator/${moderatorToken}/results-csv`}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border-2 border-gray-200 px-4 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand"
          >
            Stáhnout výsledky (CSV)
          </a>
        </section>
      )}

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}

      <button
        type="button"
        onClick={end}
        disabled={pending}
        className="mt-6 min-h-[52px] w-full rounded-2xl bg-brand px-6 text-base font-semibold text-white shadow-soft hover:bg-brand-dark disabled:opacity-60"
      >
        Ukončit anketu a zobrazit souhrn
      </button>
      <p className="mt-2 text-center text-xs text-gray-500">
        Anketa přijímá hlasy, dokud ji neukončíte{poll.closesAt ? " (nebo do data ukončení)" : ""}. Platí 30 dní od posledního hlasu. Ochrana
        proti opakovanému hlasování je jednoduchá (prohlížeč a limit na připojení) — výsledky berte jako orientační. Tento odkaz na správu
        nikomu neposílejte; najdete ho i v přehledu{" "}
        <Link href="/ankety" className="font-semibold text-brand hover:underline">
          Vaše ankety
        </Link>{" "}
        v tomto prohlížeči.
      </p>
    </main>
  );
}
