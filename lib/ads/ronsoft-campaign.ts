/**
 * Affiliate reklama Ronsoft – licence Windows (Dognet, d2=site1).
 *
 * Výchozí kreativa `standard` je časově neomezená a bez ceny.
 * Krátkodobou akci zadej do `promo` vždy s `endsAt`. Po tomto datu se sama
 * vrátí kreativa `standard`, na serveru i v prohlížeči u statických stránek.
 * Cenu v promo kreativě uváděj jen po ověření na ronsoft.cz.
 *
 * Vypnutí celé reklamy: env `NEXT_PUBLIC_RONSOFT_ENABLED=false` (nebo starší
 * `NEXT_PUBLIC_RONSOFT_BF_ENABLED=false`) + redeploy.
 */
export type RonsoftCreative = {
  id: string;
  imageUrl: string;
  imageAlt: string;
  width: number;
  height: number;
  /** Čitelný textový odkaz pod grafikou na úzkém mobilu. */
  textLink: string;
};

type RonsoftPromo = RonsoftCreative & { endsAt: string };

const STANDARD: RonsoftCreative = {
  id: "ronsoft-windows",
  imageUrl: "/ads/ronsoft-windows.webp",
  imageAlt: "Reklama: Řekni ne černé obrazovce. Řekni ano aktivovaným Windows. Licence Windows u Ronsoftu. Prohlédnout nabídku.",
  width: 2172,
  height: 724,
  textLink: "Licence Windows u Ronsoftu – Prohlédnout nabídku",
};

// Příklad: { id: "ronsoft-akce", endsAt: "2027-01-31T23:59:59+01:00", imageUrl: "/ads/…", … }
const PROMO: RonsoftPromo | null = null;

export const RONSOFT_AD = {
  enabled:
    process.env.NEXT_PUBLIC_RONSOFT_ENABLED !== "false" && process.env.NEXT_PUBLIC_RONSOFT_BF_ENABLED !== "false",
  href: "https://go.dognet.com/?chid=rpK69Esc&d1=blackwindows&d2=site1&url=https%3A%2F%2Fronsoft.cz%2Fproduct-category%2Fmicrosoft-licences%2Fwindows-licences%2F",
  disclosure: "Reklama · Pokud nakoupíte přes tento odkaz, můžeme získat provizi.",
  standard: STANDARD,
  promo: PROMO as RonsoftPromo | null,
};

/** Aktivní kreativa (promo do `endsAt`, jinak standard), nebo null, když je reklama vypnutá. */
export function getRonsoftCreative(now: Date = new Date()): RonsoftCreative | null {
  if (!RONSOFT_AD.enabled) return null;
  const promo = RONSOFT_AD.promo;
  if (promo && now.getTime() <= Date.parse(promo.endsAt)) return promo;
  return RONSOFT_AD.standard;
}

export function isRonsoftCampaignActive(): boolean {
  return RONSOFT_AD.enabled;
}
