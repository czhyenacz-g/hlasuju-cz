import { NextResponse } from "next/server";
import { getModeratorAnswers, parseAnswersQuery } from "../../../../../../lib/polls/question-types/question-answers.ts";
import { jsonError } from "../../../../../../lib/http.ts";

/** Otevřené odpovědi (stránkovaně) nebo body v obrázku — jen moderátor. */
export async function GET(request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  const query = parseAnswersQuery(new URL(request.url));
  if (!query) return jsonError("Neplatný požadavek.", 400);
  const page = await getModeratorAnswers(moderatorToken, query);
  if (!page) return jsonError("Hlasování nebo otázka nenalezena.", 404);
  return NextResponse.json(page, { headers: { "Cache-Control": "private, no-store" } });
}
