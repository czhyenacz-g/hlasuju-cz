import type { Metadata } from "next";
import Link from "next/link";
import VotingBackdrop from "../../components/VotingBackdrop.tsx";
import MyPolls from "../../components/MyPolls.tsx";
import { SITE_NAME, SITE_URL } from "../config/site.ts";
import Logo from "../../components/Logo.tsx";

const TITLE = "Vytvoř anketu a vlož ji na svůj web.";
const SUBTITLE = "Zeptej se návštěvníků na jejich názor. Bez programování, bez složitého nastavování.";
const META_TITLE = "Anketa na web zdarma – vytvoř a vlož na stránky";

export const metadata: Metadata = {
  title: META_TITLE,
  description: SUBTITLE,
  alternates: { canonical: `${SITE_URL}/ankety` },
  openGraph: { type: "website", url: `${SITE_URL}/ankety`, siteName: SITE_NAME, locale: "cs_CZ", title: META_TITLE, description: SUBTITLE },
};

const STEPS = [
  { title: "Vytvoř anketu.", text: "Otázka, 2–5 odpovědí a případně datum, kdy má hlasování skončit." },
  { title: "Zkopíruj kód.", text: "Po vytvoření uvidíš náhled, odkaz a kód pro vložení jedním kliknutím." },
  { title: "Vlož jej na svůj web.", text: "Do HTML stránky, WordPressu (blok „Vlastní HTML“) nebo jiného redakčního systému." },
];

const FEATURES = [
  "Hlasuje se hned, bez přihlašování",
  "Výsledky v procentech po odeslání hlasu",
  "Funguje na mobilu i počítači",
  "Stejný odkaz můžeš i sdílet",
];

const EXAMPLE_CODE = `<iframe src="https://hlasuju.cz/embed/123456"
  width="100%" height="420" loading="lazy"
  title="Anketa – Hlasuju.cz"></iframe>`;

const ctaClass =
  "inline-flex min-h-[56px] items-center justify-center rounded-2xl bg-brand px-8 text-lg font-semibold text-white shadow-soft transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30";

export default function WebPollsPage() {
  return (
    <main className="relative mx-auto min-h-screen max-w-4xl px-4 py-8 sm:py-14">
      <VotingBackdrop />
      <Link href="/" className="inline-flex rounded-lg hover:opacity-80 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20">
        <Logo />
      </Link>

      <header className="mx-auto mt-8 max-w-2xl text-balance text-center sm:mt-12">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand">Ankety na web</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 sm:text-5xl">{TITLE}</h1>
        <p className="mt-4 text-base text-gray-600 sm:text-lg">{SUBTITLE}</p>
        <Link href="/ankety/vytvorit" className={`mt-8 ${ctaClass}`}>
          Vytvořit anketu
        </Link>
        <p className="mt-3 text-sm text-gray-500">Zdarma a bez registrace.</p>
      </header>

      <section className="mt-12 sm:mt-16" aria-labelledby="jak-to-funguje">
        <h2 id="jak-to-funguje" className="text-center text-xl font-bold text-gray-900">
          Jak to funguje
        </h2>
        <ol className="mx-auto mt-6 grid max-w-3xl gap-4 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3 rounded-2xl bg-white/80 p-4 sm:flex-col sm:items-center sm:text-center">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-bold text-white">{index + 1}</span>
              <span>
                <span className="block font-semibold text-gray-900">{step.title}</span>
                <span className="mt-1 block text-sm text-gray-600">{step.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-12 grid gap-4 sm:mt-16 sm:gap-6 md:grid-cols-2">
        <section className="rounded-3xl border border-gray-200 bg-white p-6 shadow-soft sm:p-8">
          <h2 className="text-xl font-bold text-gray-900">Co anketa umí</h2>
          <ul className="mt-4 flex flex-col gap-2 text-gray-700">
            {FEATURES.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-0.5 text-brand">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </section>
        <section className="min-w-0 rounded-3xl border border-gray-200 bg-white p-6 shadow-soft sm:p-8">
          <h2 className="text-xl font-bold text-gray-900">Takhle vypadá kód</h2>
          <p className="mt-2 text-sm text-gray-600">Stačí ho zkopírovat do stránky. Skutečný kód dostaneš po vytvoření ankety.</p>
          <pre className="mt-4 overflow-x-auto rounded-xl bg-cream p-3 font-mono text-xs text-gray-800">{EXAMPLE_CODE}</pre>
        </section>
      </div>

      <MyPolls />

      <p className="mt-12 text-center">
        <Link href="/ankety/vytvorit" className={ctaClass}>
          Vytvořit anketu
        </Link>
      </p>
      <p className="mx-auto mt-6 max-w-xl text-center text-xs text-gray-500">
        Hlasuje se anonymně a jednou z jednoho prohlížeče. Jde o veřejnou internetovou anketu, ne o reprezentativní průzkum. Anketa platí 30 dní
        od posledního hlasu (s datem ukončení nejméně 30 dní po něm). Potřebujete hlasovat živě na přednášce?{" "}
        <Link href="/vytvorit" className="font-semibold text-brand hover:underline">
          Vytvořte prezentaci
        </Link>
        .
      </p>
    </main>
  );
}
