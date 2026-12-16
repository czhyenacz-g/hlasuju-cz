import type { Metadata } from "next";
import Link from "next/link";
import VotingBackdrop from "../../components/VotingBackdrop.tsx";
import Logo from "../../components/Logo.tsx";
import { SITE_NAME, SITE_URL } from "../config/site.ts";
import SemaphoreRequestForm from "./SemaphoreRequestForm.tsx";

const TITLE = "Hlasovací semafor – zpětná vazba během výkladu";
const DESCRIPTION =
  "Zjistěte během výkladu, jestli vás posluchači stíhají. Stálý QR kód do prezentace, tři tlačítka Rozumím / Zpomalte / Nerozumím a živé počty na mobilu. Zdarma, bez registrace.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/semafor` },
  openGraph: { type: "website", url: `${SITE_URL}/semafor`, siteName: SITE_NAME, locale: "cs_CZ", title: TITLE, description: DESCRIPTION },
};

const STEPS = [
  { title: "Zadejte e-mail", text: "Pošleme vám odkaz k vašemu semaforu. Žádná registrace ani heslo." },
  { title: "Vložte QR do prezentace", text: "QR kód je stálý — stáhněte ho jednou a použijte ve všech prezentacích." },
  { title: "Spusťte semafor", text: "Na začátku výkladu klikněte na „Spustit“. Každé spuštění začne s čistými reakcemi." },
  { title: "Sledujte reakce", text: "Na mobilu, tabletu nebo druhém monitoru vidíte, kolik lidí rozumí, chce zpomalit, nebo se ztrácí." },
];

const STATES = [
  { label: "Rozumím", color: "bg-green-500" },
  { label: "Zpomalte", color: "bg-yellow-400" },
  { label: "Nerozumím", color: "bg-red-500" },
];

export default function SemaphorePage() {
  return (
    <main className="relative mx-auto min-h-screen max-w-4xl px-4 py-8 sm:py-14">
      <VotingBackdrop />
      <Link href="/" className="inline-flex rounded-lg hover:opacity-80 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20">
        <Logo />
      </Link>

      <header className="mx-auto mt-8 max-w-2xl text-balance text-center sm:mt-12">
        <h1 className="text-3xl font-bold tracking-tight text-gray-900 sm:text-5xl">Hlasovací semafor</h1>
        <p className="mt-4 text-base text-gray-600 sm:text-lg">Zjistěte během výkladu, jestli vás posluchači stíhají.</p>
      </header>

      <section className="mx-auto mt-8 max-w-2xl rounded-3xl border border-gray-200 bg-white p-6 shadow-soft sm:mt-10 sm:p-8">
        <h2 className="text-lg font-semibold text-gray-900">Vytvořte si semafor zdarma</h2>
        <p className="mt-1 text-sm text-gray-600">Stačí e-mail — odkaz k ovládání vám pošleme do schránky.</p>
        <div className="mt-5">
          <SemaphoreRequestForm />
        </div>
      </section>

      <section className="mx-auto mt-12 max-w-2xl text-gray-700">
        <h2 className="text-xl font-bold text-gray-900">Jak semafor funguje</h2>
        <p className="mt-3">
          Přednášíte z vlastní prezentace (PowerPoint, Google Slides, PDF). Posluchači naskenují QR kód a na mobilu mají tři velká tlačítka.
          Kdykoli během výkladu klepnou, jak jim to jde:
        </p>
        <ul className="mt-4 flex flex-wrap gap-3">
          {STATES.map((state) => (
            <li key={state.label} className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 font-semibold text-gray-800">
              <span aria-hidden="true" className={`h-4 w-4 rounded-full ${state.color}`} />
              {state.label}
            </li>
          ))}
        </ul>
        <p className="mt-4">
          Vy na mobilu nebo tabletu vidíte živé počty u všech tří stavů. Každý posluchač má jednu aktuální reakci, kterou může kdykoli změnit.
          Reakce platí minutu — kdo ji neobnoví, přestane se počítat, takže čísla ukazují, jak to vypadá právě teď.
        </p>
      </section>

      <section className="mx-auto mt-12 max-w-2xl">
        <h2 className="text-xl font-bold text-gray-900">Použití ve 4 krocích</h2>
        <ol className="mt-5 grid gap-4 sm:grid-cols-2">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-2xl border border-gray-200 bg-white/80 p-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-light font-bold text-brand-dark">{index + 1}</span>
              <h3 className="mt-3 font-semibold text-gray-900">{step.title}</h3>
              <p className="mt-1 text-sm text-gray-600">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto mt-12 max-w-2xl text-gray-700">
        <h2 className="text-xl font-bold text-gray-900">Časté otázky</h2>
        <dl className="mt-4 space-y-4">
          <div>
            <dt className="font-semibold text-gray-900">Musí se posluchači registrovat?</dt>
            <dd className="mt-1">Ne. Stačí naskenovat QR kód nebo zadat šestimístný kód na hlasuju.cz.</dd>
          </div>
          <div>
            <dt className="font-semibold text-gray-900">Co když ztratím odkaz?</dt>
            <dd className="mt-1">Zadejte stejný e-mail znovu — pošleme odkaz k vašemu stávajícímu semaforu. QR kód se nemění.</dd>
          </div>
          <div>
            <dt className="font-semibold text-gray-900">Uvidí posluchači můj e-mail nebo ovládání?</dt>
            <dd className="mt-1">Ne. QR kód vede jen na tlačítka pro posluchače. Ovládat semafor jde jen odkazem z vašeho e-mailu.</dd>
          </div>
        </dl>
      </section>

      <p className="mt-12 text-center text-sm text-gray-500">
        Chcete klasické otázky a kvízy?{" "}
        <Link href="/vytvorit" className="font-semibold text-brand hover:underline">
          Vytvořte hlasování →
        </Link>
      </p>
    </main>
  );
}
