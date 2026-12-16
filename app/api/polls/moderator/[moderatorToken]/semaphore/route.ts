import { NextResponse } from "next/server";
import { getSemaphoreView, setSemaphoreRunning } from "../../../../../../lib/polls/semaphore.ts";
import { LIMITS } from "../../../../../../lib/polls/limits.ts";
import { jsonError, readJsonBody } from "../../../../../../lib/http.ts";

const NO_STORE = { "Cache-Control": "no-store" };

/** Stav semaforu pro lektora: běží? + počty platných reakcí. */
export async function GET(_request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  const view = await getSemaphoreView(moderatorToken);
  if (!view) return jsonError("Semafor nenalezen.", 404, undefined, NO_STORE);
  return NextResponse.json(view, { headers: NO_STORE });
}

/** { running: true } = spustit s čistými reakcemi, { running: false } = zastavit. */
export async function POST(request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  const body = await readJsonBody(request, LIMITS.MAX_SMALL_BODY_BYTES);
  if (!body.ok) return body.response;
  const { running } = (body.value ?? {}) as Record<string, unknown>;
  if (typeof running !== "boolean") return jsonError("Neplatný požadavek.", 400);
  if (!(await setSemaphoreRunning(moderatorToken, running))) return jsonError("Semafor nenalezen.", 404);
  return NextResponse.json({ ok: true });
}
