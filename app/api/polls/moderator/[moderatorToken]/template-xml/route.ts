import { jsonError } from "../../../../../../lib/http.ts";
import { isModeratorTokenFormat } from "../../../../../../lib/polls/find-poll.ts";
import { getEditorContent } from "../../../../../../lib/polls/get-editor-content.ts";
import { isSemaphoreModeratorToken } from "../../../../../../lib/polls/semaphore.ts";
import { pollToTemplateXml, templateFilename } from "../../../../../../lib/polls/template-xml.ts";

/**
 * Záloha obsahu hlasování v XML (jen moderátor) — slajdy, odpovědi,
 * nastavení, správné odpovědi. Bez e-mailu, tokenů, hlasů a jmen.
 * Soubor jde nahrát jako šablona na /vytvorit (docs/dotaznik-xml.md).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  if (!isModeratorTokenFormat(moderatorToken)) return jsonError("Hlasování nenalezeno.", 404);
  // Semafor nemá obsah k zálohování (jediný pevný slajd).
  if (await isSemaphoreModeratorToken(moderatorToken)) return jsonError("Semafor nemá obsah k zálohování.", 400);

  const content = await getEditorContent(moderatorToken);
  if (!content) return jsonError("Hlasování nenalezeno.", 404);

  const exportedAt = new Date();
  return new Response(pollToTemplateXml(content, exportedAt), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${templateFilename(content.publicCode, exportedAt)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
