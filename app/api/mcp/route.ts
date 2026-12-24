import { mcpConfig } from "@/lib/mcp/config";
import { createMcpRoute } from "@/lib/mcp/core";
import { reportMcp } from "@/lib/mcp/report";
import { mcpTools } from "@/lib/mcp/tools";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const route = createMcpRoute({ config: mcpConfig, tools: mcpTools, report: reportMcp });

export const GET = route.GET;
export const POST = route.POST;
export const DELETE = route.DELETE;
