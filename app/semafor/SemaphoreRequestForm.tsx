"use client";

import { useState } from "react";

/**
 * Jediné pole: e-mail. Odkaz k ovládání semaforu přijde jen e-mailem —
 * odpověď na odeslání je vždy stejná (nový i existující semafor).
 */
export default function SemaphoreRequestForm() {
  const [email, setEmail] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "sending" } | { kind: "sent"; email: string } | { kind: "error"; message: string }>({ kind: "idle" });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState({ kind: "sending" });
    try {
      const response = await fetch("/api/semafor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website: honeypot }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setState({ kind: "sent", email: email.trim() });
      else setState({ kind: "error", message: body.error ?? "Semafor se nepodařilo vytvořit. Zkuste to prosím znovu." });
    } catch {
      setState({ kind: "error", message: "Semafor se nepodařilo vytvořit. Zkontrolujte připojení." });
    }
  }

  if (state.kind === "sent") {
    return (
      <div role="status" className="rounded-2xl bg-pastel-green/70 px-5 py-4 text-gray-800">
        <p className="font-semibold">Hotovo! Odkaz k vašemu semaforu jsme poslali na {state.email}.</p>
        <p className="mt-1 text-sm text-gray-700">
          Pokud už semafor máte, přijde odkaz k tomu stávajícímu. E-mail nedorazil? Zkontrolujte složku spam.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
      <label className="sr-only" htmlFor="semafor-email">
        Váš e-mail
      </label>
      <input
        id="semafor-email"
        type="email"
        required
        autoComplete="email"
        maxLength={320}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="vas@email.cz"
        className="min-h-[56px] flex-1 rounded-2xl border-2 border-gray-200 px-4 text-lg text-gray-900 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
      />
      <input type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" aria-hidden="true" />
      <button
        type="submit"
        disabled={state.kind === "sending"}
        className="inline-flex min-h-[56px] items-center justify-center rounded-2xl bg-brand px-8 text-lg font-semibold text-white shadow-soft transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 disabled:opacity-60"
      >
        {state.kind === "sending" ? "Odesílám…" : "Vytvořit semafor"}
      </button>
      {state.kind === "error" && (
        <p role="alert" className="text-sm font-semibold text-red-700 sm:basis-full">
          {state.message}
        </p>
      )}
    </form>
  );
}
