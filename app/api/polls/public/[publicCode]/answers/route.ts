import { NextResponse } from "next/server";
import { getPublicAnswers, parseAnswersQuery } from "../../../../../../lib/polls/question-types/question-answers.ts";
import { getClientIp, jsonError, tooManyRequests } from "../../../../../../lib/http.ts";
import { checkRateLimits, hashIdentifier, RATE_LIMITS, rule } from "../../../../../../lib/rate-limit.ts";

const REASON: Record<string, [string, number]> = {
  poll_not_found: ["Hlasování nenalezeno.", 404],
  question_not_found: ["Otázka nenalezena.", 404],
  not_voted: ["Výsledky uvidíte po odeslání hlasu.", 403],
  poll_not_closed: ["Výsledky budou dostupné po ukončení hlasování.", 409],
};

/**
 * Otevřené odpovědi nebo body v obrázku pro účastníky — stejná pravidla
 * viditelnosti jako /final-results, vždy bez jmen a ID účastníků.
 */
export async function GET(request: Request, { params }: { params: Promise<{ publicCode: string }> }) {
  const { publicCode } = await params;
  const url = new URL(request.url);
  const query = parseAnswersQuery(url);
  if (!query) return jsonError("Neplatný požadavek.", 400);

  const limited = await checkRateLimits([rule("answers-ip", hashIdentifier(getClientIp(request)), RATE_LIMITS.answersPerIp)]);
  if (!limited.ok) return tooManyRequests(limited.retryAfterSeconds);

  const participantId = url.searchParams.get("participantId");
  const result = await getPublicAnswers(publicCode, participantId && participantId.length <= 64 ? participantId : null, query);
  if (!result.ok) return jsonError(...REASON[result.reason]);
  return NextResponse.json(result.page, { headers: { "Cache-Control": "private, no-store" } });
}
