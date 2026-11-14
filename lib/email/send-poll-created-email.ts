import "server-only";
import { SITE_URL } from "../../app/config/site.ts";
import { button, emailLayout, emailStyles, escapeHtml } from "./layout.ts";
import { sendEmail, type SendEmailResult } from "./send-email.ts";
import { SUPPORT_ACCOUNT, SUPPORT_AMOUNT_CZK, SUPPORT_QR_DISPLAY_SIZE, supportQrPng } from "./payment-qr.ts";
import { claimSupportRequest, markSupportRequestSent, releaseSupportRequest } from "../polls/support-request.ts";
import type { PollMode } from "../polls/types.ts";

export const POLL_CREATED_SUBJECT = "Vaše hlasování je připravené – Hlasuju.cz";

function formatCode(code: string) {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

const LIVE_STEPS = [
  "Otevřete moderátorský odkaz a ukažte účastníkům kód nebo QR kód.",
  "Účastníci zadají kód na hlasuju.cz – stačí mobil, bez registrace.",
  "Spouštějte otázky jednu po druhé a výsledky ukažte hned.",
];
const SELF_SERVICE_STEPS = [
  "Sdílejte odkaz pro účastníky – na Facebooku, v Messengeru, WhatsAppu nebo e-mailem.",
  "Nebo na správě ankety klikněte na „Vložit na web“ a zkopírujte kód pro svůj web.",
  "Výsledky sledujte na moderátorském odkazu; anketu tam i ukončíte.",
];
export const SELF_SERVICE_CREATED_SUBJECT = "Vaše anketa je připravená – Hlasuju.cz";

/** Content-ID vloženého PNG s QR Platbou (`<img src="cid:…">`). */
export const SUPPORT_QR_CID = "qr-platba-podpora";

const SUPPORT_HEADING = "Jste s Hlasuju spokojeni?";
const SUPPORT_TEXT = `Podpořte prosím náš projekt dobrovolným příspěvkem ${SUPPORT_AMOUNT_CZK} Kč. Pomůžete nám s provozem a dalším rozvojem.`;
const SUPPORT_THANKS = "Hlasuju zůstává zdarma. Děkujeme za podporu!";

function supportBlockHtml(): string {
  const { MUTED, LINE } = emailStyles;
  return `
<div style="margin:28px 0 0;padding:24px 0 0;border-top:2px solid ${LINE};text-align:center">
<p style="margin:0 0 8px;font-size:18px;font-weight:700">${escapeHtml(SUPPORT_HEADING)}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(SUPPORT_TEXT)}</p>
<img src="cid:${SUPPORT_QR_CID}" width="${SUPPORT_QR_DISPLAY_SIZE}" height="${SUPPORT_QR_DISPLAY_SIZE}" alt="QR Platba: ${escapeHtml(SUPPORT_ACCOUNT)}, ${SUPPORT_AMOUNT_CZK} Kč" style="display:block;margin:0 auto 6px;width:${SUPPORT_QR_DISPLAY_SIZE}px;height:${SUPPORT_QR_DISPLAY_SIZE}px;background:#ffffff;border:0">
<p style="margin:0 0 14px;font-size:12px;color:${MUTED}">QR Platba</p>
<p style="margin:0 0 4px;font-size:15px">Účet: <strong>${escapeHtml(SUPPORT_ACCOUNT)}</strong></p>
<p style="margin:0 0 16px;font-size:15px">Částka: <strong>${SUPPORT_AMOUNT_CZK} Kč</strong></p>
<p style="margin:0;font-size:14px;color:${MUTED}">${escapeHtml(SUPPORT_THANKS)}</p>
</div>`;
}

const SUPPORT_BLOCK_TEXT = [
  "----------------------------------------",
  SUPPORT_HEADING,
  SUPPORT_TEXT,
  "",
  `Účet: ${SUPPORT_ACCOUNT}`,
  `Částka: ${SUPPORT_AMOUNT_CZK} Kč`,
  "(V HTML verzi e-mailu je i QR kód pro platbu.)",
  "",
  SUPPORT_THANKS,
];

export function buildPollCreatedEmail(params: {
  title: string | null;
  publicCode: string;
  moderatorToken: string;
  mode?: PollMode;
  /** Jednorázová žádost o příspěvek (vložený obrázek `cid:SUPPORT_QR_CID` musí jít jako příloha). */
  supportRequest?: boolean;
}) {
  const selfService = params.mode === "self_service";
  const steps = selfService ? SELF_SERVICE_STEPS : LIVE_STEPS;
  const publicUrl = `${SITE_URL}/${params.publicCode}`;
  const moderatorUrl = `${SITE_URL}/m/${params.moderatorToken}`;
  const { MUTED, LAVENDER, BRAND } = emailStyles;
  const title = params.title?.trim() || null;

  const html = emailLayout({
    preheader: `Kód pro účastníky: ${formatCode(params.publicCode)}`,
    heading: selfService
      ? title
        ? `Anketa „${title}“ přijímá hlasy`
        : "Vaše anketa přijímá hlasy"
      : title
        ? `Hlasování „${title}“ je připravené`
        : "Vaše hlasování je připravené",
    body: `
<p style="margin:0 0 8px;font-size:15px;color:${MUTED}">Kód pro účastníky</p>
<p style="margin:0 0 20px;padding:14px 18px;background:${LAVENDER};border-radius:14px;font-size:30px;font-weight:700;letter-spacing:4px;color:${BRAND};text-align:center">${escapeHtml(formatCode(params.publicCode))}</p>
<p style="margin:0 0 6px;font-size:15px"><strong>Odkaz pro účastníky</strong> (můžete ho sdílet):</p>
<p style="margin:0 0 20px;font-size:15px"><a href="${escapeHtml(publicUrl)}" style="color:${BRAND}">${escapeHtml(publicUrl)}</a></p>
<p style="margin:0 0 6px;font-size:15px"><strong>Váš moderátorský odkaz</strong> – ${selfService ? "výsledky, sdílení, kód pro web a ukončení ankety" : "spouštíte jím otázky a vidíte výsledky"}:</p>
<p style="margin:0 0 16px">${button(moderatorUrl, selfService ? "Otevřít správu ankety" : "Otevřít správu hlasování")}</p>
<p style="margin:0 0 20px;font-size:13px;color:${MUTED};word-break:break-all">${escapeHtml(moderatorUrl)}</p>
<p style="margin:0 0 20px;padding:12px 14px;border-radius:12px;background:#fff7e6;font-size:14px">🔒 Moderátorský odkaz nikomu nepřeposílejte – kdo ho má, může hlasování ovládat a upravovat.</p>
<p style="margin:0 0 8px;font-size:15px"><strong>Jak na to</strong></p>
<ol style="margin:0;padding-left:20px;font-size:15px;line-height:1.6">
${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("\n")}
</ol>${params.supportRequest ? supportBlockHtml() : ""}`,
  });

  const text = [
    selfService
      ? title
        ? `Anketa „${title}“ přijímá hlasy.`
        : "Vaše anketa přijímá hlasy."
      : title
        ? `Hlasování „${title}“ je připravené.`
        : "Vaše hlasování je připravené.",
    "",
    `Kód pro účastníky: ${formatCode(params.publicCode)}`,
    `Odkaz pro účastníky: ${publicUrl}`,
    "",
    `Váš moderátorský odkaz (${selfService ? "výsledky, sdílení, kód pro web a ukončení ankety" : "spouštíte jím otázky a vidíte výsledky"}):`,
    moderatorUrl,
    "Moderátorský odkaz nikomu nepřeposílejte – kdo ho má, může hlasování ovládat a upravovat.",
    "",
    "Jak na to:",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    ...(params.supportRequest ? [...SUPPORT_BLOCK_TEXT, ""] : []),
    "hlasuju.cz",
  ].join("\n");

  return { subject: selfService ? SELF_SERVICE_CREATED_SUBJECT : POLL_CREATED_SUBJECT, html, text };
}

/**
 * Fail-open: bez RESEND_API_KEY nebo při chybě Resendu se nic nerozbije —
 * vytvoření hlasování uspěje vždy (volá se přes after() až po odpovědi).
 *
 * `newPoll`: e-mail k právě vytvořené prezentaci (ne opětovné zaslání
 * přístupu) — jen tehdy se zvažuje jednorázová žádost o příspěvek
 * (lib/polls/support-request.ts). Chyba evidence ani QR kódu nesmí
 * zabránit odeslání přístupu; pak jde e-mail bez žádosti.
 */
export async function sendPollCreatedEmail(params: {
  to: string;
  title: string | null;
  publicCode: string;
  moderatorToken: string;
  mode?: PollMode;
  newPoll?: boolean;
}): Promise<SendEmailResult> {
  const plain = () => sendEmail({ to: params.to, ...buildPollCreatedEmail(params) });
  if (!params.newPoll) return plain();

  let qrPng: Buffer;
  try {
    if (!(await claimSupportRequest(params.to, params.publicCode))) return plain();
  } catch (error) {
    console.error("Žádost o příspěvek: evidence selhala:", error instanceof Error ? error.name : "unknown");
    return plain();
  }
  try {
    qrPng = await supportQrPng();
  } catch (error) {
    console.error("Žádost o příspěvek: QR kód selhal:", error instanceof Error ? error.name : "unknown");
    await releaseSupportRequest(params.to).catch(() => {});
    return plain();
  }

  const result = await sendEmail({
    to: params.to,
    ...buildPollCreatedEmail({ ...params, supportRequest: true }),
    attachments: [{ filename: "qr-platba.png", content: qrPng, contentType: "image/png", inlineContentId: SUPPORT_QR_CID }],
  });
  try {
    if (result.ok) await markSupportRequestSent(params.to);
    else await releaseSupportRequest(params.to);
  } catch (error) {
    console.error("Žádost o příspěvek: zápis výsledku selhal:", error instanceof Error ? error.name : "unknown");
  }
  return result;
}
