import QRCode from "qrcode";

// Dobrovolný příspěvek na provoz (žádost v přístupovém e-mailu, viz
// lib/polls/support-request.ts). Jeden společný QR kód pro všechny —
// bez variabilního symbolu, platby se nepárují.
export const SUPPORT_ACCOUNT = "8216903002/5500";
export const SUPPORT_AMOUNT_CZK = 200;
export const SUPPORT_MESSAGE = "Podpora Hlasuju.cz";

/**
 * Český IBAN z čísla účtu „[předčíslí-]číslo/kód banky“:
 * CZ + 2 kontrolní číslice + kód banky (4) + předčíslí (6) + číslo (10),
 * kontrolní číslice podle ISO 13616 (mod 97).
 */
export function czechAccountToIban(account: string): string {
  const match = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/.exec(account.trim());
  if (!match) throw new Error("Neplatné číslo účtu.");
  const [, prefix = "", number, bank] = match;
  const bban = bank + prefix.padStart(6, "0") + number.padStart(10, "0");
  // "CZ00" na konec, písmena jako čísla (C=12, Z=35).
  const remainder = BigInt(bban + "123500") % BigInt(97);
  const check = String(BigInt(98) - remainder).padStart(2, "0");
  return `CZ${check}${bban}`;
}

/** IBAN je platný, když (BBAN + země + kontrolní číslice) mod 97 == 1. */
export function isValidIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  const rearranged = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  return BigInt(rearranged) % BigInt(97) === BigInt(1);
}

/** Řetězec QR Platby (Short Payment Descriptor, formát SPD 1.0 ČBA). */
export function buildSupportSpd(): string {
  return [
    "SPD",
    "1.0",
    `ACC:${czechAccountToIban(SUPPORT_ACCOUNT)}`,
    `AM:${SUPPORT_AMOUNT_CZK.toFixed(2)}`,
    "CC:CZK",
    `MSG:${SUPPORT_MESSAGE}`,
  ].join("*");
}

/** Velikost obrázku v e-mailu (CSS px); PNG má víc pixelů kvůli ostrosti. */
export const SUPPORT_QR_DISPLAY_SIZE = 220;

let cachedPng: Promise<Buffer> | null = null;

/**
 * PNG s QR kódem (lokálně, knihovna `qrcode`): korekce chyb M (doporučení
 * QR Platby), černá na bílé, tichá zóna 4 moduly. Obsah je pro všechny
 * stejný, proto se vygeneruje jen jednou za běh procesu.
 */
export function supportQrPng(): Promise<Buffer> {
  cachedPng ??= QRCode.toBuffer(buildSupportSpd(), {
    type: "png",
    errorCorrectionLevel: "M",
    margin: 4,
    scale: 10,
    color: { dark: "#000000", light: "#ffffff" },
  }).catch((error: unknown) => {
    cachedPng = null;
    throw error;
  });
  return cachedPng;
}
