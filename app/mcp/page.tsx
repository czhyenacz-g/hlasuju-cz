import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { McpPage, type McpUi } from "../../components/mcp/McpPage.tsx";
import { mcpConfig } from "../../lib/mcp/config.ts";
import { isPublic } from "../../lib/mcp/core.ts";
import { mcpStrings } from "../../lib/mcp/strings.ts";
import { mcpTools } from "../../lib/mcp/tools.ts";
import { ComparisonShell } from "../../components/comparison/ComparisonPage.tsx";

const t = mcpStrings[mcpConfig.lang];
const title = t.title(mcpConfig.name);
const description = t.metaDescription(mcpConfig.name);

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/mcp" },
  openGraph: { type: "website", title, description, url: "/mcp" },
};

const ui: McpUi = {
  wrap: "mx-auto mt-8 max-w-3xl leading-relaxed sm:mt-12",
  h1: "text-3xl font-bold tracking-tight text-gray-900 sm:text-5xl",
  lead: "mt-4 text-lg text-gray-600",
  h2: "mt-12 text-xl font-bold text-gray-900 sm:text-2xl",
  h3: "text-lg font-semibold text-gray-900",
  text: "text-gray-700",
  muted: "text-gray-600",
  card: "rounded-3xl border border-gray-200 bg-white p-5 shadow-soft sm:p-6",
  code: "rounded-xl border border-gray-200 bg-gray-50 p-3 font-mono text-gray-900",
  button: "inline-flex min-h-[44px] items-center justify-center rounded-2xl border-2 border-brand/30 bg-brand-light/60 px-5 text-sm font-semibold text-brand-dark hover:bg-brand-light disabled:opacity-60",
  link: "font-semibold text-brand-dark underline-offset-4 hover:underline",
  input: "min-h-[44px] rounded-xl border border-gray-300 bg-white px-3 text-gray-900",
};

export default function Page() {
  if (!isPublic(mcpConfig, mcpTools)) notFound();
  return (
    <ComparisonShell>
      <McpPage config={mcpConfig} tools={mcpTools} ui={ui} />
    </ComparisonShell>
  );
}
