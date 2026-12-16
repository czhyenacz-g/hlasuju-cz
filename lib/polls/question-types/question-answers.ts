import "server-only";
import { and, asc, count, desc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { getDb } from "../../../db/index.ts";
import { polls, questions, votes } from "../../../db/schema.ts";
import { rankedParticipants, toLabel } from "../get-question-responses.ts";
import { checkPublicResultsAccess } from "../get-final-results.ts";
import { LIMITS } from "../limits.ts";
import type { OpenAnswersPage, PinAnswers } from "../types.ts";

export type AnswersQuery = { questionId: number; newestFirst: boolean; search: string; cursor: number | null };

/** Parametry z URL: ?questionId=…&order=newest|oldest&q=…&cursor=… (null = neplatné). */
export function parseAnswersQuery(url: URL): AnswersQuery | null {
  const questionId = Number(url.searchParams.get("questionId"));
  const rawCursor = url.searchParams.get("cursor");
  const cursor = rawCursor === null ? null : Number(rawCursor);
  const order = url.searchParams.get("order") ?? "newest";
  const search = (url.searchParams.get("q") ?? "").trim();
  const isId = (value: number) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
  if (!isId(questionId) || (cursor !== null && !isId(cursor))) return null;
  if (order !== "newest" && order !== "oldest") return null;
  if (search.length > LIMITS.MAX_ANSWER_SEARCH_LENGTH || search.includes("\u0000")) return null;
  return { questionId, newestFirst: order === "newest", search, cursor };
}

async function loadAnswers(pollId: number, query: AnswersQuery, withNames: boolean): Promise<OpenAnswersPage | PinAnswers | null> {
  const db = getDb();
  const [question] = await db
    .select({ id: questions.id, questionType: questions.questionType })
    .from(questions)
    .where(and(eq(questions.id, query.questionId), eq(questions.pollId, pollId), ne(questions.status, "prepared")))
    .limit(1);
  if (!question) return null;

  if (question.questionType === "pin_on_image") {
    // Jen body, bez vazby na účastníka.
    const rows = await db.select({ points: votes.answerPoints }).from(votes).where(eq(votes.questionId, question.id)).orderBy(asc(votes.id));
    return { type: "pin_on_image", points: rows.flatMap((row) => row.points ?? []) };
  }
  if (question.questionType !== "open") return null;

  // Doslovné hledání: %, _ a \ od uživatele nejsou zástupné znaky.
  const pattern = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
  const matching = and(eq(votes.questionId, question.id), query.search ? sql`${votes.answerText} ilike ${pattern}` : undefined);
  const page = and(matching, query.cursor === null ? undefined : query.newestFirst ? lt(votes.id, query.cursor) : gt(votes.id, query.cursor));
  const order = query.newestFirst ? desc(votes.id) : asc(votes.id);
  // O řádek víc = pozná se, že existuje další stránka.
  const limit = LIMITS.OPEN_ANSWERS_PAGE_SIZE + 1;

  const [{ total }] = await db.select({ total: count() }).from(votes).where(matching);
  const ranked = rankedParticipants(db, pollId);
  const rows = withNames
    ? (
        await db
          .select({ id: votes.id, text: votes.answerText, name: ranked.name, n: ranked.n, nameIndex: ranked.nameIndex, nameCount: ranked.nameCount })
          .from(votes)
          .innerJoin(ranked, eq(ranked.participantId, votes.participantId))
          .where(page)
          .orderBy(order)
          .limit(limit)
      ).map((row) => ({ id: row.id, text: row.text ?? "", label: toLabel(row) }))
    : (await db.select({ id: votes.id, text: votes.answerText }).from(votes).where(page).orderBy(order).limit(limit)).map((row) => ({
        id: row.id,
        text: row.text ?? "",
        label: null,
      }));

  const hasMore = rows.length === limit;
  const shown = hasMore ? rows.slice(0, -1) : rows;
  return { type: "open", total, rows: shown, nextCursor: hasMore ? shown[shown.length - 1].id : null };
}

/** Moderátor: jména jen u jmenovitého hlasování, u anonymního žádné označení účastníka. */
export async function getModeratorAnswers(moderatorToken: string, query: AnswersQuery): Promise<OpenAnswersPage | PinAnswers | null> {
  const [poll] = await getDb()
    .select({ id: polls.id, named: polls.requireParticipantName })
    .from(polls)
    .where(and(eq(polls.moderatorToken, moderatorToken), gt(polls.expiresAt, new Date())))
    .limit(1);
  return poll ? loadAnswers(poll.id, query, poll.named) : null;
}

export type PublicAnswersResult =
  | { ok: true; page: OpenAnswersPage | PinAnswers }
  | { ok: false; reason: "poll_not_found" | "poll_not_closed" | "not_voted" | "question_not_found" };

/** Účastníci: stejná pravidla viditelnosti jako finální výsledky a nikdy žádná jména. */
export async function getPublicAnswers(publicCode: string, participantId: string | null, query: AnswersQuery): Promise<PublicAnswersResult> {
  const access = await checkPublicResultsAccess(publicCode, participantId);
  if (!access.ok) return access;
  const page = await loadAnswers(access.poll.id, query, false);
  return page ? { ok: true, page } : { ok: false, reason: "question_not_found" };
}
