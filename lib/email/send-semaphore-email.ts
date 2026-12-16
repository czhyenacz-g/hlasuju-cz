import "server-only";
import { SITE_URL } from "../../app/config/site.ts";
import { button, emailLayout, emailStyles, escapeHtml } from "./layout.ts";
import { sendEmail, type SendEmailResult } from "./send-email.ts";

export const SEMAPHORE_EMAIL_SUBJECT = "Váš Hlasovací semafor – Hlasuju.cz";

function formatCode(code: string) {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

const STEPS = [
  "Otevřete svůj semafor a stáhněte si QR kód – je stálý, vložte ho do svých prezentací.",
  "Na začátku výkladu klikněte na „Spustit“. Každé spuštění začne s čistými reakcemi.",
  "Posluchači naskenují QR kód a během výkladu klepají Rozumím / Zpomalte / Nerozumím.",
  "Počty reakcí sledujte na mobilu, tabletu nebo druhém monitoru.",
];

/** Stejný e-mail pro nový i existující semafor (odkaz se posílá jen sem). */
export function buildSemaphoreEmail(params: { publicCode: string; moderatorToken: string }) {
  const publicUrl = `${SITE_URL}/${params.publicCode}`;
  const moderatorUrl = `${SITE_URL}/m/${params.moderatorToken}`;
  const { MUTED, LAVENDER, BRAND } = emailStyles;

  const html = emailLayout({
    preheader: `Kód pro posluchače: ${formatCode(params.publicCode)}`,
    heading: "Váš Hlasovací semafor",
    body: `
<p style="margin:0 0 6px;font-size:15px"><strong>Váš odkaz pro ovládání semaforu</strong> – spustíte ho a vidíte reakce:</p>
<p style="margin:0 0 16px">${button(moderatorUrl, "Otevřít semafor")}</p>
<p style="margin:0 0 20px;font-size:13px;color:${MUTED};word-break:break-all">${escapeHtml(moderatorUrl)}</p>
<p style="margin:0 0 20px;padding:12px 14px;border-radius:12px;background:#fff7e6;font-size:14px">🔒 Tento odkaz nikomu nepřeposílejte – kdo ho má, může semafor ovládat. Posluchačům dávejte jen QR kód nebo kód níže.</p>
<p style="margin:0 0 8px;font-size:15px;color:${MUTED}">Stálý kód pro posluchače</p>
<p style="margin:0 0 12px;padding:14px 18px;background:${LAVENDER};border-radius:14px;font-size:30px;font-weight:700;letter-spacing:4px;color:${BRAND};text-align:center">${escapeHtml(formatCode(params.publicCode))}</p>
<p style="margin:0 0 20px;font-size:15px"><a href="${escapeHtml(publicUrl)}" style="color:${BRAND}">${escapeHtml(publicUrl)}</a></p>
<p style="margin:0 0 8px;font-size:15px"><strong>Jak na to</strong></p>
<ol style="margin:0;padding-left:20px;font-size:15px;line-height:1.6">
${STEPS.map((step) => `<li>${escapeHtml(step)}</li>`).join("\n")}
</ol>
<p style="margin:16px 0 0;font-size:13px;color:${MUTED}">Odkaz platí rok od posledního spuštění. Když ho ztratíte, zadejte stejný e-mail na ${escapeHtml(SITE_URL)}/semafor a pošleme ho znovu.</p>`,
  });

  const text = [
    "Váš Hlasovací semafor",
    "",
    "Odkaz pro ovládání semaforu (nikomu ho nepřeposílejte):",
    moderatorUrl,
    "",
    `Stálý kód pro posluchače: ${formatCode(params.publicCode)}`,
    publicUrl,
    "",
    "Jak na to:",
    ...STEPS.map((step, index) => `${index + 1}. ${step}`),
    "",
    `Odkaz platí rok od posledního spuštění. Když ho ztratíte, zadejte stejný e-mail na ${SITE_URL}/semafor.`,
    "",
    "hlasuju.cz",
  ].join("\n");

  return { subject: SEMAPHORE_EMAIL_SUBJECT, html, text };
}

export async function sendSemaphoreEmail(params: { to: string; publicCode: string; moderatorToken: string }): Promise<SendEmailResult> {
  return sendEmail({ to: params.to, ...buildSemaphoreEmail(params) });
}
