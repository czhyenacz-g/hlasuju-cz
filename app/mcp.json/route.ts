import { mcpConfig } from "@/lib/mcp/config";
import { isPublic, mcpJson } from "@/lib/mcp/core";
import { mcpTools } from "@/lib/mcp/tools";

export const dynamic = "force-static";

export function GET(): Response {
  if (!isPublic(mcpConfig, mcpTools)) return new Response("Not found", { status: 404 });
  return Response.json(mcpJson(mcpConfig, mcpTools), { headers: { "Access-Control-Allow-Origin": "*" } });
}
