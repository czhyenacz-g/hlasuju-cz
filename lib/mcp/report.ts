// Měření používání MCP. Podrobnosti jdou do logu, počty skutečného použití do Vercel Web Analytics.
// Neukládáme parametry volání, IP adresu ani obsah odpovědí. Chyba měření nesmí ovlivnit server.
import { track } from "@vercel/analytics/server";
import { after } from "next/server";
import type { McpEvent } from "./core.ts";

export function reportMcp(event: () => McpEvent): void {
  after(async () => {
    const e = event();
    console.log(JSON.stringify({ log: "mcp", ...e }));
    if (e.source !== "client" || !process.env.VERCEL) return;
    // Nejvýš dvě vlastnosti na událost, víc tarif Pro neumí.
    await track(e.event, { tool: e.tool ?? "", detail: e.error ?? e.client ?? "" }).catch(() => {});
  });
}
