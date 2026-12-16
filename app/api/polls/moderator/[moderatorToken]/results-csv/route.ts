import { exportResultsCsv } from "../../../../../../lib/polls/export-results.ts";
import { jsonError } from "../../../../../../lib/http.ts";

/**
 * Výsledky jako CSV (jen moderátor): celé hlasování, nebo ?questionId=… =
 * jedna otázka se sloupci podle typu. Anonymní hlasování nikdy neobsahuje
 * označení účastníků.
 */
export async function GET(request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  const raw = new URL(request.url).searchParams.get("questionId");
  const questionId = raw === null ? undefined : Number(raw);
  if (questionId !== undefined && (!Number.isSafeInteger(questionId) || questionId <= 0)) return jsonError("Neplatný požadavek.", 400);

  const result = await exportResultsCsv(moderatorToken, questionId);
  if (!result) return jsonError("Hlasování nebo otázka nenalezena.", 404);
  return new Response(result.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
