// Vygeneruje server.json pro MCP Registry z lib/mcp/config.ts: node scripts/mcp-server-json.ts
import { writeFileSync } from "node:fs";
import { mcpConfig } from "../lib/mcp/config.ts";
import { serverJson } from "../lib/mcp/core.ts";

writeFileSync(new URL("../server.json", import.meta.url), JSON.stringify(serverJson(mcpConfig), null, 2) + "\n");
