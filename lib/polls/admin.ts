import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "../../db/index.ts";
import { pollImages, polls, questions, votes } from "../../db/schema.ts";
import { isPublicCodeFormat } from "./find-poll.ts";
import { maskEmail } from "./send-results-email.ts";

// Správa závadných anket provozovatelem (scripts/admin-poll.ts). Žádný
// veřejný endpoint — spouští se jen s přístupem k produkční DB.

export type AdminPollInfo = {
  publicCode: string;
  mode: string;
  status: string;
  title: string | null;
  question: string | null;
  votes: number;
  createdAt: string;
  expiresAt: string;
  closesAt: string | null;
  expired: boolean;
  email: string | null;
  storedImages: number;
};

export async function getAdminPollInfo(publicCode: string): Promise<AdminPollInfo | null> {
  if (!isPublicCodeFormat(publicCode)) return null;
  const db = getDb();
  const [poll] = await db.select().from(polls).where(eq(polls.publicCode, publicCode)).limit(1);
  if (!poll) return null;
  const [first] = await db.select({ text: questions.text }).from(questions).where(eq(questions.pollId, poll.id)).orderBy(questions.position).limit(1);
  const [voteCount] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(votes)
    .innerJoin(questions, eq(votes.questionId, questions.id))
    .where(eq(questions.pollId, poll.id));
  const [images] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(pollImages)
    .where(and(eq(pollImages.pollId, poll.id), isNull(pollImages.deletedAt)));
  return {
    publicCode,
    mode: poll.mode,
    status: poll.status,
    title: poll.title,
    question: first?.text ?? null,
    votes: voteCount?.count ?? 0,
    createdAt: poll.createdAt.toISOString(),
    expiresAt: poll.expiresAt.toISOString(),
    closesAt: poll.closesAt?.toISOString() ?? null,
    expired: poll.expiresAt.getTime() <= Date.now(),
    email: poll.email ? maskEmail(poll.email) : null,
    storedImages: images?.count ?? 0,
  };
}

/**
 * Zablokuje hlasování/anketu okamžitě: uzavře ho a nastaví platnost na
 * „teď“. Všechny čtecí cesty filtrují `expires_at > now()`, takže
 * veřejná stránka, widget, hlasování i moderátorský odkaz hned vrací
 * 404 a nic se nedá obnovit (prodloužení platnosti vyžaduje platné
 * hlasování). Obrázky smaže denní úklid po 7 dnech jako u vypršelých.
 */
export async function blockPoll(publicCode: string): Promise<boolean> {
  if (!isPublicCodeFormat(publicCode)) return false;
  const rows = await getDb()
    .update(polls)
    .set({ status: "closed", expiresAt: sql`now()` })
    .where(eq(polls.publicCode, publicCode))
    .returning({ id: polls.id });
  return rows.length > 0;
}

export type DeletePollResult = { ok: true } | { ok: false; reason: "not_found" | "has_images" };

/**
 * Trvale smaže hlasování včetně otázek, odpovědí a hlasů (cascade).
 * Pokud má v Content API ještě obrázky, odmítne — evidence poll_images
 * by zmizela a soubory by zůstaly osiřelé. Pak: zablokovat a smazat
 * až po denním úklidu (7 dní).
 */
export async function deletePoll(publicCode: string): Promise<DeletePollResult> {
  if (!isPublicCodeFormat(publicCode)) return { ok: false, reason: "not_found" };
  const db = getDb();
  const [poll] = await db.select({ id: polls.id }).from(polls).where(eq(polls.publicCode, publicCode)).limit(1);
  if (!poll) return { ok: false, reason: "not_found" };
  const [images] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(pollImages)
    .where(and(eq(pollImages.pollId, poll.id), isNull(pollImages.deletedAt)));
  if ((images?.count ?? 0) > 0) return { ok: false, reason: "has_images" };
  await db.delete(polls).where(eq(polls.id, poll.id));
  return { ok: true };
}
