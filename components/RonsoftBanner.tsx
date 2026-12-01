"use client";

import Image from "next/image";
import { useSyncExternalStore } from "react";
import { RONSOFT_AD, getRonsoftCreative } from "../lib/ads/ronsoft-campaign.ts";

/**
 * Jediný banner Ronsoft na stránce, v proudu obsahu, bez sticky prvků a
 * překryvů. Celý blok je jeden affiliate odkaz (`rel="sponsored"`). Na úzkém
 * mobilu je text v grafice drobný, proto je pod ní čitelný textový řádek.
 */
const subscribeNoop = () => () => {};
const currentCreative = () => getRonsoftCreative();

export default function RonsoftBanner({ className = "", tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  // Staticky vygenerovaná stránka může přežít konec promo akce, proto se
  // kreativa v prohlížeči dopočítá podle aktuálního času.
  const c = useSyncExternalStore(subscribeNoop, currentCreative, currentCreative);

  if (!c) return null;

  // Světlá varianta má podklad, protože některé titulky mají pod obsahem fotku nebo vzor.
  const muted = tone === "dark" ? "text-white/60" : "inline-block rounded bg-white/90 px-2 py-0.5 text-gray-700";
  const strong = tone === "dark" ? "text-white" : "text-gray-900";
  const border = tone === "dark" ? "border-white/10" : "border-gray-200";

  return (
    <aside aria-label="Reklama" data-campaign={c.id} className={`mx-auto w-full max-w-4xl ${className}`}>
      <a
        href={RONSOFT_AD.href}
        target="_blank"
        rel="sponsored nofollow noopener noreferrer"
        className={`block overflow-hidden rounded-lg border ${border} transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2`}
      >
        <Image
          src={c.imageUrl}
          alt={c.imageAlt}
          width={c.width}
          height={c.height}
          sizes="(min-width: 1024px) 896px, 100vw"
          className="block h-auto w-full"
        />
        <span className={`block px-3 py-2 text-center text-sm font-semibold underline sm:hidden ${strong}`}>{c.textLink}</span>
      </a>
      <p className={`mt-1.5 text-xs ${muted}`}>{RONSOFT_AD.disclosure}</p>
    </aside>
  );
}
