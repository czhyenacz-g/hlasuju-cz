import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ModeratorConsole from "./ModeratorConsole.tsx";
import SemaphoreConsole from "./SemaphoreConsole.tsx";
import { isSemaphoreModeratorToken } from "../../../lib/polls/semaphore.ts";
import { SITE_URL } from "../../config/site.ts";
import { findPollByModeratorToken } from "../../../lib/polls/find-poll.ts";

export const metadata: Metadata = {
  title: "Řízení hlasování",
  robots: { index: false, follow: false },
};

export default async function ModeratorPage({ params }: { params: Promise<{ moderatorToken: string }> }) {
  const { moderatorToken } = await params;
  if (!(await findPollByModeratorToken(moderatorToken))) notFound();
  if (await isSemaphoreModeratorToken(moderatorToken)) return <SemaphoreConsole moderatorToken={moderatorToken} siteUrl={SITE_URL} />;
  return <ModeratorConsole moderatorToken={moderatorToken} />;
}
