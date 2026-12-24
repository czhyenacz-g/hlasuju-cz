import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { mcpConfig } from "../lib/mcp/config.ts";
import { allTools, configProblems, createMcpRoute, llmsTxt, mcpJson, serverJson, type McpEvent } from "../lib/mcp/core.ts";
import { mcpTools } from "../lib/mcp/tools.ts";

// Oficiální MCP klient proti skutečné obsluze /api/mcp, bez sítě.
const URL_ = `${mcpConfig.url}/api/mcp`;
const events: (() => McpEvent)[] = [];
const route = createMcpRoute({ config: { ...mcpConfig, visibility: "public" }, tools: mcpTools, report: (e) => events.push(e) });
const live = configProblems(mcpConfig, mcpTools).length === 0;

async function connect(modern: boolean) {
  const client = new Client({ name: "test", version: "1" }, modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : undefined);
  await client.connect(new StreamableHTTPClientTransport(new URL(URL_), {
    requestInit: { headers: { "x-mcp-source": "test" } },
    fetch: async (input, init) => {
      const request = new Request(input as string, init);
      return request.method === "POST" ? route.POST(request) : request.method === "DELETE" ? route.DELETE() : route.GET(request);
    },
  }));
  return client;
}

test("veřejný projekt má úplnou konfiguraci bez textů ze šablony", () => {
  if (mcpConfig.visibility === "public") assert.deepEqual(configProblems(mcpConfig, mcpTools), []);
});

test("server.json odpovídá konfiguraci (jinak spusťte node scripts/mcp-server-json.ts)", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8")), JSON.parse(JSON.stringify(serverJson(mcpConfig))));
});

for (const modern of [false, true]) {
  test(`${modern ? "nový" : "starší"} protokol: seznam a volání všech nástrojů`, { skip: !live }, async () => {
    const client = await connect(modern);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), allTools(mcpConfig, mcpTools).map((t) => t.name));
    for (const tool of allTools(mcpConfig, mcpTools)) {
      const result = await client.callTool({ name: tool.name, arguments: tool.example });
      assert.ok(!result.isError, `${tool.name}: ${JSON.stringify(result.content)}`);
      assert.ok(JSON.stringify(result.structuredContent).length < 40_000, `${tool.name}: příliš dlouhá odpověď`);
    }
    await client.close();
  });
}

test("neznámý nástroj, cizí Origin, velký a neplatný požadavek", { skip: !live }, async () => {
  const client = await connect(false);
  const unknown = await client.callTool({ name: "neexistuje", arguments: {} }).then((r) => Boolean(r.isError), () => true);
  assert.ok(unknown);
  await client.close();
  const post = (body: string, headers = {}) => route.POST(new Request(URL_, { method: "POST", body, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } }));
  assert.equal((await post("{}", { origin: "https://cizi.web" })).status, 403);
  assert.equal((await post("x".repeat(40_000))).status, 413);
  assert.equal((await post("{")).status, 400);
  assert.equal(route.GET(new Request(URL_)).status, 405);
});

test("měření rozlišuje úspěch a chybu a neobsahuje parametry", { skip: !live }, () => {
  const all = events.map((e) => e());
  assert.ok(all.some((e) => e.event === "mcp_tool_success") && all.some((e) => e.event === "mcp_tool_error" && e.tool === "unknown"));
  for (const e of all) assert.ok(Object.keys(e).every((k) => ["event", "project", "source", "tool", "error", "client", "ms"].includes(k)));
});

test("neúplná nebo soukromá konfigurace nic nezveřejní", async () => {
  for (const config of [{ ...mcpConfig, visibility: "private" as const }, { ...mcpConfig, visibility: "public" as const, name: "PROJECT_NAME" }]) {
    const closed = createMcpRoute({ config, tools: mcpTools });
    assert.equal((await closed.POST(new Request(URL_, { method: "POST", body: "{}" }))).status, 404);
    assert.equal(closed.GET(new Request(URL_)).status, 404);
  }
});

test("metadata uvádějí skutečné nástroje a adresy", { skip: !live }, () => {
  const names = allTools(mcpConfig, mcpTools).map((t) => t.name);
  assert.deepEqual(mcpJson(mcpConfig, mcpTools).tools.map((t) => t.name), names);
  for (const name of names) assert.ok(llmsTxt(mcpConfig, mcpTools).includes(name));
});
