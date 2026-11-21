// Kód pro vložení ankety na cizí web a protokol automatické výšky.
//
// Widget (/embed/<kód>) posílá rodičovské stránce jen svou výšku:
//   { type: "hlasuju:height", code: "<veřejný kód>", height: <px> }
// Přiložený skript ji přijme jen od iframe, který sám vložil (kontrola
// e.source) a jen z domény Hlasuju.cz (e.origin), a výšku omezí na
// rozumný rozsah. Když web skripty nepovolí (některé redakční systémy je
// mažou), funguje samotný iframe s výchozí výškou a vnitřním posunem.

export const EMBED_HEIGHT_MESSAGE = "hlasuju:height";
export const EMBED_DEFAULT_HEIGHT = 420;
export const EMBED_MIN_HEIGHT = 160;
export const EMBED_MAX_HEIGHT = 1600;

/** Veřejný kód je vždy 6 číslic — do HTML/JS se nic jiného nedostane. */
function assertCode(publicCode: string) {
  if (!/^\d{6}$/.test(publicCode)) throw new Error("Neplatný veřejný kód.");
}

/** Origin bez koncového lomítka, jen http(s) — kvůli vložení do atributu a JS řetězce. */
function safeOrigin(origin: string): string {
  const url = new URL(origin);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Neplatný origin.");
  return url.origin;
}

export function embedIframe(origin: string, publicCode: string): string {
  assertCode(publicCode);
  const base = safeOrigin(origin);
  return `<iframe id="hlasuju-${publicCode}" src="${base}/embed/${publicCode}" width="100%" height="${EMBED_DEFAULT_HEIGHT}" style="border:0;max-width:640px;display:block" title="Anketa – Hlasuju.cz" loading="lazy"></iframe>`;
}

export function embedResizeScript(origin: string, publicCode: string): string {
  assertCode(publicCode);
  const base = safeOrigin(origin);
  return (
    `<script>addEventListener("message",function(e){var f=document.getElementById("hlasuju-${publicCode}");` +
    `if(!f||e.origin!=="${base}"||e.source!==f.contentWindow||!e.data||e.data.type!=="${EMBED_HEIGHT_MESSAGE}")return;` +
    `var h=Math.round(Number(e.data.height));if(h>0)f.style.height=Math.min(Math.max(h,${EMBED_MIN_HEIGHT}),${EMBED_MAX_HEIGHT})+"px"});</script>`
  );
}

/** Kód pro vložení — jen veřejný kód, nikdy moderátorský token. */
export function embedCode(origin: string, publicCode: string): string {
  return `${embedIframe(origin, publicCode)}\n${embedResizeScript(origin, publicCode)}`;
}

/** Výška z přijaté zprávy, nebo null (cizí / neplatná zpráva). */
export function readHeightMessage(data: unknown, publicCode: string): number | null {
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message.type !== EMBED_HEIGHT_MESSAGE || message.code !== publicCode) return null;
  const height = Math.round(Number(message.height));
  if (!Number.isFinite(height) || height <= 0) return null;
  return Math.min(Math.max(height, EMBED_MIN_HEIGHT), EMBED_MAX_HEIGHT);
}
