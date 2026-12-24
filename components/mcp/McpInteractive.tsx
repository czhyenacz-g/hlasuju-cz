"use client";

import { track } from "@vercel/analytics";
import { useState } from "react";
import type { McpClientStrings } from "@/lib/mcp/strings";

export function CopyButton({ value, event, className, t }: { value: string; event: "mcp_endpoint_copy" | "mcp_example_click"; className: string; t: McpClientStrings }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
      track(event);
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2500);
  }
  return (
    <button type="button" onClick={copy} className={className}>
      <span aria-live="polite">{state === "copied" ? t.copied : state === "failed" ? t.copyFailed : t.copy}</span>
    </button>
  );
}

export function GuideDetails({ client, summary, className, summaryClassName, children }: { client: string; summary: string; className: string; summaryClassName: string; children: React.ReactNode }) {
  return (
    <details className={className} onToggle={(e) => e.currentTarget.open && track("mcp_connection_guide_open", { client })}>
      <summary className={summaryClassName}>{summary}</summary>
      {children}
    </details>
  );
}

export type TryField = { name: string; type?: string; options?: string[]; value: string };

/** Zavolá skutečný MCP server webu. Nástroje jsou jen pro čtení a jejich seznam určuje server. */
/** Seznamy a objekty se v ukázce zadávají jako JSON. Neplatný JSON projde jako text a server vrátí srozumitelnou chybu. */
const isJson = (f: TryField) => f.type === "array" || f.type === "object";
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function TryTool({ tool, fields, ui, t }: { tool: string; fields: TryField[]; ui: { button: string; input: string; code: string; muted: string }; t: McpClientStrings }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.value])));
  const [state, setState] = useState<{ busy?: boolean; text?: string; failed?: boolean }>({});

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setState({ busy: true });
    track("mcp_demo_run", { tool });
    const args = Object.fromEntries(fields.filter((f) => values[f.name] !== "").map((f) => [f.name, f.type === "number" || f.type === "integer" ? Number(values[f.name]) : f.type === "boolean" ? values[f.name] === "true" : isJson(f) ? parseJson(values[f.name]) : values[f.name]]));
    try {
      const response = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "x-mcp-source": "web-demo" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      });
      const body = await response.text();
      const data = body.trimStart().startsWith("{") ? body : (body.split("\n").findLast((line) => line.startsWith("data:")) ?? "").slice(5);
      const { result } = JSON.parse(data) as { result?: { structuredContent?: unknown; content?: { text?: string }[] } };
      if (!result) throw new Error("no result");
      setState({ text: result.structuredContent ? JSON.stringify(result.structuredContent, null, 2) : (result.content?.[0]?.text ?? "") });
    } catch {
      setState({ failed: true });
    }
  }

  return (
    <form onSubmit={run} className="mt-4">
      {fields.length > 0 && (
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.name} className={`block text-sm ${ui.muted}`}>
              <span className="font-mono">{f.name}</span>
              {f.options ? (
                <select className={`mt-1 block w-full ${ui.input}`} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                  <option value="">–</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : isJson(f) ? (
                <textarea className={`mt-1 block w-full py-2 font-mono text-xs ${ui.input}`} rows={6} maxLength={4000} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
              ) : (
                <input className={`mt-1 block w-full ${ui.input}`} type={f.type === "number" || f.type === "integer" ? "number" : "text"} step="any" maxLength={200} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
              )}
            </label>
          ))}
        </div>
      )}
      <button type="submit" disabled={state.busy} className={ui.button}>{state.busy ? t.running : t.run}</button>
      <div aria-live="polite">
        {state.failed && <p className={`mt-3 text-sm ${ui.muted}`}>{t.runFailed}</p>}
        {state.text && <pre aria-label={t.result} tabIndex={0} className={`mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs ${ui.code}`}>{state.text}</pre>}
      </div>
    </form>
  );
}
