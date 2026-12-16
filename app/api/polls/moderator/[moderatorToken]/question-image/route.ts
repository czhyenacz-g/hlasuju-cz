import { getQuestionImageUrl } from "../../../../../../lib/polls/find-poll.ts";
import { LIMITS } from "../../../../../../lib/polls/limits.ts";
import { jsonError } from "../../../../../../lib/http.ts";

/**
 * Obrázek otázky „Bod v obrázku“ z vlastní domény — kvůli stažení
 * vizualizace jako PNG (canvas s obrázkem z jiné domény prohlížeč nedovolí
 * uložit). Jen moderátor a jen adresa uložená u otázky (tu server přijal
 * z vlastního úložiště), nikdy adresa z požadavku.
 */
export async function GET(request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  const questionId = Number(new URL(request.url).searchParams.get("questionId"));
  if (!Number.isSafeInteger(questionId) || questionId <= 0) return jsonError("Neplatný požadavek.", 400);
  const imageUrl = await getQuestionImageUrl(moderatorToken, questionId);
  if (!imageUrl) return jsonError("Obrázek nenalezen.", 404);

  try {
    const response = await fetch(imageUrl, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    const type = response.headers.get("content-type")?.split(";")[0] ?? "";
    if (!response.ok || !["image/webp", "image/jpeg", "image/png"].includes(type)) throw new Error(`HTTP ${response.status} ${type}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > LIMITS.MAX_IMAGE_BYTES) throw new Error("příliš velký soubor");
    return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    console.error("Načtení obrázku otázky selhalo:", error instanceof Error ? error.message : error);
    return jsonError("Obrázek se teď nepodařilo načíst.", 502);
  }
}
