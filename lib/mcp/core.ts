// Veřejný MCP server pro čtení. Soubor je ve všech projektech stejný (zdroj: repozitář starter),
// projektové věci patří do config.ts a tools.ts. Nic tu nezávisí na Next.js, jde testovat samostatně.
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";

export type McpLang = "cs" | "en" | "de";
export type McpLink = { title: string; description: string; /** Cesta na webu, nebo celá https adresa. */ url: string; category?: string };

export type McpConfig = {
  id: string;
  /** Jen "public" se zveřejní. Soukromý projekt má modul připravený, ale všechny adresy vrací 404. */
  visibility: "public" | "private";
  /** Jméno v MCP Registry, například com.darbujan/projekt. Po registraci neměnit. */
  registryName: string;
  name: string;
  /** Kanonická adresa webu bez lomítka na konci. */
  url: string;
  lang: McpLang;
  country: string;
  description: string;
  descriptionEn: string;
  /** Anglicky, nejvýš 100 znaků (limit MCP Registry). */
  shortEn: string;
  /** Jaký problém web řeší. */
  problem: string;
  /** Úvod stránky /mcp: co připojením člověk získá. */
  lead: string;
  audience: string[];
  topics: string[];
  capabilities: string[];
  /** Kategorie a klíčová slova pro katalogy, anglicky. */
  categories: string[];
  keywords: string[];
  links: McpLink[];
  /** Dotazy v přirozeném jazyce, které jdou zodpovědět dostupnými nástroji. */
  examples: string[];
  examplesEn: string[];
  /** Odkud data jsou, jak jsou čerstvá a co v nich chybí. Jen ověřené údaje. */
  dataNote: string;
  dataNoteEn: string;
  contactUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
  logoUrl?: string;
  version: string;
};

export type McpTool = {
  name: string;
  title: string;
  /** Popis pro AI klienty, anglicky. */
  description: string;
  /** Popis pro stránku /mcp v jazyce webu. */
  about: string;
  input: z.ZodObject;
  /** Ukázkové parametry pro dokumentaci, vyzkoušení na webu a testy. */
  example: Record<string, unknown>;
  run: (args: never) => unknown;
};

export function defineTool<S extends z.ZodObject>(tool: Omit<McpTool, "input" | "example" | "run"> & { input: S; example: z.input<S>; run: (args: z.output<S>) => unknown }): McpTool {
  return tool as unknown as McpTool;
}

export const MCP_LIMITS = { requestsPerMinute: 60, maxBodyBytes: 32 * 1024, toolTimeoutMs: 10_000 };

export const absolute = (config: McpConfig, url: string): string => (/^https?:\/\//.test(url) ? url : config.url + (url === "/" ? "/" : url));
export const endpointUrl = (config: McpConfig): string => `${config.url}/api/mcp`;
export const docsUrl = (config: McpConfig): string => `${config.url}/mcp`;

/** Porovnávání textu bez diakritiky a velikosti písmen. */
export const fold = (value: string): string => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const PLACEHOLDER = /PROJECT_[A-Z]+|\bTODO\b|example\.(com|org)|lorem ipsum/i;

/** Seznam chyb v konfiguraci. Dokud není prázdný, server se nezveřejní. */
export function configProblems(config: McpConfig, tools: McpTool[]): string[] {
  const problems: string[] = [];
  const text = JSON.stringify([config, tools.map((t) => [t.name, t.title, t.description, t.about])]);
  const placeholder = text.match(PLACEHOLDER);
  if (placeholder) problems.push(`nevyplněný text: ${placeholder[0]}`);
  if (!/^https:\/\/[^/]+$/.test(config.url)) problems.push("url musí být https adresa bez lomítka na konci");
  if (!/^[a-z0-9.-]+\/[a-z0-9._-]+$/.test(config.registryName)) problems.push("registryName má špatný tvar");
  if (!config.shortEn || config.shortEn.length > 100) problems.push("shortEn musí mít 1 až 100 znaků");
  for (const key of ["id", "name", "description", "descriptionEn", "problem", "lead", "dataNote", "dataNoteEn"] as const) if (!config[key].trim()) problems.push(`chybí ${key}`);
  if (!config.links.length) problems.push("chybí links");
  if (!config.examples.length || config.examples.length !== config.examplesEn.length) problems.push("examples a examplesEn musí mít stejný počet položek");
  const names = allTools(config, tools).map((t) => t.name);
  if (new Set(names).size !== names.length) problems.push("názvy nástrojů se opakují");
  return problems;
}

export const isPublic = (config: McpConfig, tools: McpTool[]): boolean => config.visibility === "public" && configProblems(config, tools).length === 0;

const BASE_TEXT = {
  cs: { info: ["Informace o projektu", "Co web dělá, pro koho je a jaké má nástroje."], links: ["Důležité odkazy", "Hlavní veřejné stránky webu s krátkým popisem."] },
  en: { info: ["Project information", "What the site does, who it is for and which tools it has."], links: ["Important links", "The main public pages with a short description."] },
  de: { info: ["Informationen zum Projekt", "Was die Website bietet, für wen sie ist und welche Werkzeuge es gibt."], links: ["Wichtige Links", "Die wichtigsten öffentlichen Seiten mit kurzer Beschreibung."] },
} as const;

/** Povinné nástroje každého projektu a za nimi projektové. */
export function allTools(config: McpConfig, tools: McpTool[]): McpTool[] {
  const t = BASE_TEXT[config.lang];
  const links = () => config.links.map((l) => ({ ...l, url: absolute(config, l.url) }));
  return [
    defineTool({
      name: "get_project_info",
      title: t.info[0],
      description: `Returns what ${config.name} is, who it is for, its language, data coverage and available tools.`,
      about: t.info[1],
      input: z.object({}),
      example: {},
      run: () => ({
        name: config.name,
        website: config.url,
        description: config.description,
        description_en: config.descriptionEn,
        problem: config.problem,
        language: config.lang,
        country: config.country,
        topics: config.topics,
        audience: config.audience,
        capabilities: config.capabilities,
        tools: ["get_project_info", "get_important_links", ...tools.map((x) => x.name)],
        data_note: config.dataNoteEn,
        authentication_required: false,
        read_only: true,
        documentation: docsUrl(config),
        version: config.version,
      }),
    }),
    defineTool({
      name: "get_important_links",
      title: t.links[0],
      description: `Returns the main public pages of ${config.name} with absolute URLs and short descriptions.`,
      about: t.links[1],
      input: z.object({}),
      example: {},
      run: () => ({ links: links() }),
    }),
    ...tools,
  ];
}

// ---------- strojová metadata ----------

const inputSchema = (tool: McpTool) => {
  const { $schema: _omit, ...schema } = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  void _omit;
  return schema as { properties?: Record<string, { type?: string; description?: string; enum?: string[]; default?: unknown }>; required?: string[] };
};

export const toolDocs = (config: McpConfig, tools: McpTool[]) =>
  allTools(config, tools).map((t) => ({ name: t.name, title: t.title, description: t.description, about: t.about, input_schema: inputSchema(t), example_arguments: t.example }));

export function mcpJson(config: McpConfig, tools: McpTool[]) {
  return {
    id: config.id,
    name: config.registryName,
    title: config.name,
    website: config.url,
    description: config.description,
    description_en: config.descriptionEn,
    language: config.lang,
    country: config.country,
    categories: config.categories,
    keywords: config.keywords,
    documentation: docsUrl(config),
    endpoint: endpointUrl(config),
    transport: "streamable-http",
    authentication: "none",
    read_only: true,
    price: "free",
    version: config.version,
    tools: toolDocs(config, tools).map(({ about: _about, ...t }) => (void _about, t)),
    examples: config.examples,
    examples_en: config.examplesEn,
    links: config.links.map((l) => ({ ...l, url: absolute(config, l.url) })),
    data_note: config.dataNote,
    data_note_en: config.dataNoteEn,
    ...(config.logoUrl && { logo: absolute(config, config.logoUrl) }),
    ...(config.contactUrl && { contact: config.contactUrl.startsWith("mailto:") ? config.contactUrl : absolute(config, config.contactUrl) }),
    ...(config.privacyUrl && { privacy: absolute(config, config.privacyUrl) }),
    ...(config.termsUrl && { terms: absolute(config, config.termsUrl) }),
  };
}

/** Podklad pro oficiální MCP Registry. Soubor server.json v repozitáři z něj generuje scripts/mcp-server-json.ts. */
export function serverJson(config: McpConfig) {
  const logo = config.logoUrl && absolute(config, config.logoUrl);
  const mime = logo && ({ svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as Record<string, string>)[logo.split(".").pop() ?? ""];
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    name: config.registryName,
    title: config.name,
    description: config.shortEn,
    version: config.version,
    websiteUrl: docsUrl(config),
    ...(logo && mime && { icons: [{ src: logo, mimeType: mime }] }),
    remotes: [{ type: "streamable-http", url: endpointUrl(config) }],
  };
}

const LLMS = {
  cs: { purpose: "Co web řeší", audience: "Pro koho", lang: "Jazyk a země", pages: "Důležité stránky", mcp: "MCP server", docs: "Dokumentace", endpoint: "Adresa (Streamable HTTP, bez přihlášení, jen čtení)", meta: "Strojová metadata", tools: "Nástroje", data: "Data" },
  en: { purpose: "Purpose", audience: "Audience", lang: "Language and country", pages: "Key pages", mcp: "MCP server", docs: "Documentation", endpoint: "Endpoint (Streamable HTTP, no sign-in, read-only)", meta: "Machine-readable metadata", tools: "Tools", data: "Data" },
  de: { purpose: "Wofür die Website da ist", audience: "Zielgruppe", lang: "Sprache und Land", pages: "Wichtige Seiten", mcp: "MCP-Server", docs: "Dokumentation", endpoint: "Adresse (Streamable HTTP, ohne Anmeldung, nur Lesen)", meta: "Maschinenlesbare Metadaten", tools: "Werkzeuge", data: "Daten" },
} as const;

export function llmsTxt(config: McpConfig, tools: McpTool[]): string {
  const t = LLMS[config.lang];
  return `# ${config.name}

> ${config.description}

${config.lang === "en" ? "" : `In English: ${config.descriptionEn}\n\n`}- ${t.purpose}: ${config.problem}
- ${t.audience}: ${config.audience.join(", ")}
- ${t.lang}: ${config.lang}, ${config.country}

## ${t.pages}
${config.links.map((l) => `- [${l.title}](${absolute(config, l.url)}): ${l.description}`).join("\n")}

## ${t.mcp}
- ${t.docs}: ${docsUrl(config)}
- ${t.endpoint}: ${endpointUrl(config)}
- ${t.meta}: ${config.url}/mcp.json

### ${t.tools}
${allTools(config, tools).map((x) => `- ${x.name}: ${x.description}`).join("\n")}

## ${t.data}
${config.dataNote}
`;
}

// ---------- protokol ----------

export type McpEvent = {
  event: "mcp_connect" | "mcp_tools_list" | "mcp_tool_success" | "mcp_tool_error" | "mcp_rate_limited";
  project: string;
  /** client = skutečné použití. web-demo, monitor, test a robot se do statistik použití nepočítají. */
  source: "client" | "web-demo" | "monitor" | "test" | "robot";
  tool?: string;
  error?: "invalid_request" | "timeout" | "failed";
  client?: string;
  ms?: number;
};

const rpcError = (status: number, message: string, headers?: HeadersInit): Response =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers: { "Cache-Control": "no-store", ...headers } });

function sourceOf(request: Request): McpEvent["source"] {
  const declared = request.headers.get("x-mcp-source");
  if (declared === "monitor" || declared === "test" || declared === "web-demo") return declared;
  return /bot\b|crawl|spider|uptime|inspector\.registry/i.test(request.headers.get("user-agent") ?? "") ? "robot" : "client";
}

/** Jen název, který klient sám uvádí. Nic dalšího o klientovi nezjišťujeme. */
function clientName(message: Record<string, unknown>, request: Request): string | undefined {
  const params = message.params as { clientInfo?: { name?: unknown }; _meta?: Record<string, { name?: unknown }> } | undefined;
  const name = params?.clientInfo?.name ?? params?._meta?.["io.modelcontextprotocol/clientInfo"]?.name ?? request.headers.get("user-agent")?.split(/[/\s(]/)[0];
  return typeof name === "string" ? name.replace(/[^\w .@/-]/g, "").slice(0, 40) : undefined;
}

/**
 * Vytvoří obsluhu /api/mcp. `report` dostane funkci, která událost vrátí až po dokončení odpovědi,
 * protože výsledek nástroje je u starších klientů známý až na konci streamu.
 */
export function createMcpRoute(options: { config: McpConfig; tools: McpTool[]; report?: (event: () => McpEvent) => void }) {
  const { config, report } = options;
  const enabled = isPublic(config, options.tools);
  const tools = allTools(config, options.tools);
  const hits = new Map<string, { count: number; reset: number }>();

  function limited(ip: string): number {
    const now = Date.now();
    if (hits.size > 5000) for (const [key, value] of hits) if (value.reset <= now) hits.delete(key);
    const hit = hits.get(ip);
    if (!hit || hit.reset <= now) return hits.set(ip, { count: 1, reset: now + 60_000 }), 0;
    return ++hit.count > MCP_LIMITS.requestsPerMinute ? Math.ceil((hit.reset - now) / 1000) : 0;
  }

  function buildServer(outcome: { ok?: boolean; error?: McpEvent["error"] }): McpServer {
    const server = new McpServer(
      { name: config.registryName, title: config.name, version: config.version, websiteUrl: config.url },
      { instructions: `${config.descriptionEn} ${config.dataNoteEn}` },
    );
    for (const tool of tools) {
      server.registerTool(
        tool.name,
        { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
        async (args: unknown) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), MCP_LIMITS.toolTimeoutMs); });
            const result = (await Promise.race([Promise.resolve().then(() => tool.run(args as never)), timeout])) as Record<string, unknown>;
            outcome.ok = true;
            return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent: result };
          } catch (error) {
            const message = error instanceof Error ? error.message : "unknown";
            outcome.error = message === "timeout" ? "timeout" : "failed";
            console.error(`MCP ${tool.name}:`, message);
            return { isError: true, content: [{ type: "text" as const, text: "The tool is temporarily unavailable. Try again later." }] };
          } finally {
            clearTimeout(timer);
          }
        },
      );
    }
    return server;
  }

  async function POST(request: Request): Promise<Response> {
    if (!enabled) return rpcError(404, "Not found.");
    const origin = request.headers.get("origin");
    // Klienti mimo prohlížeč Origin neposílají. Z prohlížeče smí volat jen vlastní web.
    if (origin && origin !== config.url && origin !== new URL(request.url).origin) return rpcError(403, "Origin not allowed.");
    const source = sourceOf(request);
    const retry = limited(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local");
    if (retry) {
      report?.(() => ({ event: "mcp_rate_limited", project: config.id, source }));
      return rpcError(429, "Too many requests.", { "Retry-After": String(retry) });
    }
    if (Number(request.headers.get("content-length") ?? 0) > MCP_LIMITS.maxBodyBytes) return rpcError(413, "Request is too large.");
    const raw = await request.text();
    if (Buffer.byteLength(raw) > MCP_LIMITS.maxBodyBytes) return rpcError(413, "Request is too large.");
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }, { status: 400 });
    }
    if (Array.isArray(body) || !body || typeof body !== "object") return rpcError(400, "Send one JSON-RPC message per request.");

    const started = Date.now();
    const outcome: { ok?: boolean; error?: McpEvent["error"] } = {};
    const method = body.method;
    const base = { project: config.id, source, client: clientName(body, request) };
    if (method === "tools/call") {
      const asked = (body.params as { name?: unknown } | undefined)?.name;
      const tool = tools.find((t) => t.name === asked)?.name ?? "unknown";
      report?.(() => ({ ...base, tool, ms: Date.now() - started, ...(outcome.ok ? { event: "mcp_tool_success" } : { event: "mcp_tool_error", error: outcome.error ?? "invalid_request" }) }));
    } else if (method === "tools/list") report?.(() => ({ ...base, event: "mcp_tools_list" }));
    else if (method === "initialize" || method === "server/discover") report?.(() => ({ ...base, event: "mcp_connect" }));

    // Bez relací: každý požadavek má vlastní server. Obslouží protokol 2026-07-28 i starší klienty.
    const handler = createMcpHandler(() => buildServer(outcome), { responseMode: "json", onerror: () => {} });
    return handler.fetch(new Request(request.url, { method: "POST", headers: request.headers, body: raw, signal: request.signal }), { parsedBody: body });
  }

  function GET(request: Request): Response {
    if (!enabled) return rpcError(404, "Not found.");
    if (request.headers.get("accept")?.includes("text/html")) return Response.redirect(docsUrl(config), 307);
    return rpcError(405, "Use POST (MCP Streamable HTTP).", { Allow: "POST" });
  }

  const DELETE = (): Response => rpcError(enabled ? 405 : 404, "This server has no sessions.", { Allow: "POST" });
  return { GET, POST, DELETE };
}
