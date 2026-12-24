import { mcpConfig } from "@/lib/mcp/config";
import { isPublic, llmsTxt } from "@/lib/mcp/core";
import { mcpTools } from "@/lib/mcp/tools";

export const dynamic = "force-static";

export function GET(): Response {
  if (!isPublic(mcpConfig, mcpTools)) return new Response("Not found", { status: 404 });
  return new Response(llmsTxt(mcpConfig, mcpTools), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
