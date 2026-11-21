import type { Metadata } from "next";
import Link from "next/link";
import PollEditor from "../../vytvorit/PollEditor.tsx";
import VotingBackdrop from "../../../components/VotingBackdrop.tsx";
import { isImageStorageConfigured } from "../../../lib/images/storage.ts";
import Logo from "../../../components/Logo.tsx";

export const metadata: Metadata = {
  title: "Vytvořit anketu na web",
  robots: { index: false, follow: true },
};

export default function CreateWebPollPage() {
  return (
    <main className="relative mx-auto min-h-screen max-w-3xl px-4 py-8 sm:py-12">
      <VotingBackdrop />
      <Link href="/ankety" className="inline-flex rounded-lg hover:opacity-80 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20">
        <Logo />
      </Link>
      <h1 className="mt-6 text-3xl font-bold tracking-tight text-gray-900">Vytvořit anketu na web</h1>
      <p className="mt-2 text-gray-600">
        Jedna otázka, 2–5 odpovědí, volitelně datum ukončení. Hlasovat se dá hned po vytvoření – uvidíte náhled, odkaz ke sdílení a kód
        pro vložení na web.
      </p>
      <div className="mt-8">
        <PollEditor mode="create" pollMode="self_service" imagesEnabled={isImageStorageConfigured()} />
      </div>
    </main>
  );
}
