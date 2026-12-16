import { NextResponse } from "next/server";
import { findOrCreateSemaphore } from "../../../lib/polls/semaphore.ts";
import { normalizeEmail } from "../../../lib/polls/support-request.ts";
import { LIMITS } from "../../../lib/polls/limits.ts";
import { EMAIL_PATTERN } from "../../../lib/polls/validate.ts";
import { isEmailConfigured } from "../../../lib/email/send-email.ts";
import { sendSemaphoreEmail } from "../../../lib/email/send-semaphore-email.ts";
import { getClientIp, jsonError, readJsonBody, tooManyRequests } from "../../../lib/http.ts";
import { checkRateLimits, hashIdentifier, RATE_LIMITS, rule } from "../../../lib/rate-limit.ts";

/**
 * Žádost o Hlasovací semafor (/semafor). Odkaz k ovládání jde VÝHRADNĚ
 * e-mailem — odpověď je vždy stejná, ať semafor pro adresu existoval, nebo
 * vznikl teď (návštěvník tak nezjistí cizí odkaz ani to, kdo semafor má).
 * Stejná adresa = stejný semafor (žádné kopie).
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request, LIMITS.MAX_SMALL_BODY_BYTES);
  if (!body.ok) return body.response;
  const { email, website } = (body.value ?? {}) as Record<string, unknown>;

  // Honeypot (stejně jako formulář pro vytvoření hlasování).
  if (typeof website === "string" && website.trim() !== "") return jsonError("Neplatný požadavek.", 400);
  if (typeof email !== "string" || email.trim().length > LIMITS.MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email.trim())) {
    return jsonError("Zadejte platný e-mail.", 400);
  }
  if (!isEmailConfigured()) return jsonError("Odesílání e-mailů teď nefunguje. Zkuste to prosím později.", 503);

  const normalized = normalizeEmail(email);
  const ipHash = hashIdentifier(getClientIp(request));
  const limited = await checkRateLimits([
    rule("semafor-ip", ipHash, RATE_LIMITS.semaphorePerIp),
    rule("semafor-ip-day", ipHash, RATE_LIMITS.semaphorePerIpDaily),
    rule("semafor-email-day", hashIdentifier(normalized), RATE_LIMITS.semaphorePerEmailDaily),
  ]);
  if (!limited.ok) return tooManyRequests(limited.retryAfterSeconds);

  const semaphore = await findOrCreateSemaphore(normalized);
  // Čeká se na výsledek: e-mail je jediná cesta k odkazu, takže „Hotovo“
  // smí přijít, jen když ho služba opravdu přijala.
  const mail = await sendSemaphoreEmail({ to: normalized, publicCode: semaphore.publicCode, moderatorToken: semaphore.moderatorToken });
  if (!mail.ok) return jsonError("E-mail se nepodařilo odeslat. Zkuste to prosím za chvíli znovu.", 502);

  return NextResponse.json({ ok: true });
}
