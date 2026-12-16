import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { and, eq, sql } from "drizzle-orm";
import { jsonRequest, routeParams, setupTestDb } from "./helpers/db.ts";
import * as semaforRoute from "../app/api/semafor/route.ts";
import * as semaphoreRoute from "../app/api/polls/moderator/[moderatorToken]/semaphore/route.ts";
import * as duplicateRoute from "../app/api/polls/moderator/[moderatorToken]/duplicate/route.ts";
import { createPoll, getModerator, getPublic, vote } from "./helpers/polls.ts";
import { claimSupportRequest } from "../lib/polls/support-request.ts";
import { options, polls, questions, votes } from "../db/schema.ts";

// Resend SDK volá globální fetch — zachytí se, žádný e-mail neodchází ven.
type SentEmail = { to: string; subject: string; html: string; text: string };
const sent: SentEmail[] = [];
const realFetch = globalThis.fetch;
let testDb: Awaited<ReturnType<typeof setupTestDb>>;

before(async () => {
  testDb = await setupTestDb();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("https://api.resend.com/")) return realFetch(input, init);
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ id: `email-${sent.length}` }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  delete process.env.RESEND_API_KEY;
  await testDb.close();
});
beforeEach(() => {
  sent.length = 0;
  process.env.RESEND_API_KEY = "re_test_key";
});

async function waitForSent(count: number) {
  for (let i = 0; i < 100 && sent.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
}

async function requestSemaphore(email: string, extra: Record<string, unknown> = {}, ip?: string) {
  const response = await semaforRoute.POST(jsonRequest("/api/semafor", "POST", { email, ...extra }, ip));
  return { response, text: await response.text() };
}

/** Odkaz z e-mailu → moderátorský token a veřejný kód (jako lektor). */
async function semaphoreFor(email: string) {
  const before = sent.length;
  const { response } = await requestSemaphore(email);
  assert.equal(response.status, 200);
  await waitForSent(before + 1);
  const mail = sent[sent.length - 1];
  const token = /\/m\/([A-Za-z0-9_-]+)/.exec(mail.text)![1];
  const code = /\/(\d{6})\b/.exec(mail.text)![1];
  return { token, code, mail };
}

async function state(token: string) {
  const response = await semaphoreRoute.GET(jsonRequest("/x", "GET"), routeParams({ moderatorToken: token }));
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}

async function setRunning(token: string, running: boolean) {
  return semaphoreRoute.POST(jsonRequest("/x", "POST", { running }), routeParams({ moderatorToken: token }));
}

async function slideOf(code: string) {
  const [slide] = await testDb.db
    .select({ id: questions.id })
    .from(questions)
    .innerJoin(polls, eq(questions.pollId, polls.id))
    .where(and(eq(polls.publicCode, code), eq(questions.kind, "semaphore")));
  const optionRows = await testDb.db.select({ id: options.id }).from(options).where(eq(options.questionId, slide.id)).orderBy(options.position);
  return { id: slide.id, green: optionRows[0].id, yellow: optionRows[1].id, red: optionRows[2].id };
}

describe("Hlasovací semafor — vytvoření a přístup", () => {
  test("neplatný e-mail / honeypot 400; bez e-mailové služby 503 a nic nevznikne", async () => {
    assert.equal((await requestSemaphore("neni-email")).response.status, 400);
    assert.equal((await requestSemaphore("bot@example.cz", { website: "spam" })).response.status, 400);
    delete process.env.RESEND_API_KEY;
    assert.equal((await requestSemaphore("bez-sluzby@example.cz")).response.status, 503);
    const [row] = await testDb.db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(polls).where(eq(polls.email, "bez-sluzby@example.cz"));
    assert.equal(row.count, 0);
  });

  test("nový e-mail: semafor se třemi stavy, odkaz JEN v e-mailu, odpověď bez přístupových údajů", async () => {
    const { response, text } = await requestSemaphore("Lektor.Novy@Example.cz");
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(text), { ok: true });
    await waitForSent(1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "lektor.novy@example.cz");
    const token = /\/m\/([A-Za-z0-9_-]+)/.exec(sent[0].text)![1];
    assert.ok(!text.includes(token));

    const [poll] = await testDb.db.select().from(polls).where(eq(polls.moderatorToken, token));
    assert.equal(poll.email, "lektor.novy@example.cz");
    assert.ok(poll.expiresAt.getTime() > Date.now() + 360 * 24 * 60 * 60 * 1000);
    const slides = await testDb.db.select({ kind: questions.kind, id: questions.id }).from(questions).where(eq(questions.pollId, poll.id));
    assert.deepEqual(slides.map((s) => s.kind), ["semaphore"]);
    const labels = await testDb.db.select({ text: options.text }).from(options).where(eq(options.questionId, slides[0].id)).orderBy(options.position);
    assert.deepEqual(labels.map((o) => o.text), ["Rozumím", "Zpomalte", "Nerozumím"]);
  });

  test("stejný e-mail znovu: stejný semafor (žádná kopie), identická odpověď, odkaz znovu e-mailem", async () => {
    const first = await semaphoreFor("opakovane@example.cz");
    const again = await requestSemaphore("  OPAKOVANE@example.cz ");
    assert.equal(again.response.status, 200);
    assert.deepEqual(JSON.parse(again.text), { ok: true });
    await waitForSent(2);
    assert.ok(sent[1].text.includes(`/m/${first.token}`));
    const [row] = await testDb.db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(polls).where(eq(polls.email, "opakovane@example.cz"));
    assert.equal(row.count, 1);
  });

  test("souběžné žádosti se stejným e-mailem vytvoří jen jeden semafor", async () => {
    const results = await Promise.all([requestSemaphore("soubeh@example.cz"), requestSemaphore("soubeh@example.cz")]);
    assert.deepEqual(results.map((r) => r.response.status), [200, 200]);
    const [row] = await testDb.db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(polls).where(eq(polls.email, "soubeh@example.cz"));
    assert.equal(row.count, 1);
  });

  test("limit žádostí na jeden e-mail (ochrana cizí schránky)", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await requestSemaphore("limit@example.cz")).response.status);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
  });

  test("veřejný kód neumožní ovládání a neprozradí e-mail; editor i kopie jsou pro semafor zavřené", async () => {
    const { token, code } = await semaphoreFor("soukromi@example.cz");
    const publicView = await getPublic(code);
    assert.equal(publicView.response.status, 200);
    assert.ok(!publicView.text.includes("soukromi@example.cz"));
    assert.ok(!publicView.text.includes(token));
    // Kód ani náhodný řetězec nejsou moderátorský token.
    assert.equal((await state(code)).status, 404);
    assert.equal((await setRunning(code, true)).status, 404);
    assert.equal((await state("x".repeat(43))).status, 404);
    const duplicate = await duplicateRoute.POST(jsonRequest("/x", "POST"), routeParams({ moderatorToken: token }));
    assert.notEqual(duplicate.status, 201);
    assert.notEqual(duplicate.status, 200);
  });
});

describe("Hlasovací semafor — průběh", () => {
  test("nespuštěný semafor: účastník vidí, že neběží, reakci server nepřijme", async () => {
    const { token, code } = await semaphoreFor("nespusteny@example.cz");
    const slide = await slideOf(code);
    const view = (await getPublic(code)).body;
    assert.deepEqual(view.semaphore, { running: false, runId: null });
    assert.equal(view.activeQuestion, null);
    assert.equal((await vote(code, slide.id, slide.green, "p1")).response.status, 409);
    assert.deepEqual((await state(token)).body, { publicCode: code, running: false, counts: { green: 0, yellow: 0, red: 0 } });
  });

  test("reakce z více zařízení; změna a obnovení nezvyšují počet účastníků; žádná procenta", async () => {
    const { token, code } = await semaphoreFor("prubeh@example.cz");
    const slide = await slideOf(code);
    assert.equal((await setRunning(token, true)).status, 200);
    const open = (await getPublic(code)).body;
    assert.equal(open.semaphore.running, true);
    assert.deepEqual(open.activeQuestion.options.map((o: { text: string }) => o.text), ["Rozumím", "Zpomalte", "Nerozumím"]);

    for (const [participant, option] of [["telefon-a", slide.green], ["telefon-b", slide.green], ["tablet-c", slide.yellow], ["telefon-d", slide.red]] as const) {
      assert.equal((await vote(code, slide.id, option, participant)).response.status, 200);
    }
    assert.deepEqual((await state(token)).body.counts, { green: 2, yellow: 1, red: 1 });

    // Změna stavu: z „Rozumím“ na „Nerozumím“; obnovení stejného stavu.
    assert.equal((await vote(code, slide.id, slide.red, "telefon-a")).response.status, 200);
    assert.equal((await vote(code, slide.id, slide.yellow, "tablet-c")).response.status, 200);
    const body = (await state(token)).body;
    assert.deepEqual(body.counts, { green: 1, yellow: 1, red: 2 });
    assert.deepEqual(Object.keys(body).sort(), ["counts", "publicCode", "running"]);
  });

  test("reakce bez obnovení po 60 s vyprší (nepočítá se jako zelená); obnovení ji vrátí", async () => {
    const { token, code } = await semaphoreFor("expirace@example.cz");
    const slide = await slideOf(code);
    await setRunning(token, true);
    await vote(code, slide.id, slide.green, "stary");
    await vote(code, slide.id, slide.red, "cerstvy");
    const age = async (participant: string, ms: number) =>
      testDb.db.update(votes).set({ createdAt: new Date(Date.now() - ms) }).where(and(eq(votes.questionId, slide.id), eq(votes.participantId, participant)));
    await age("stary", 61_000);
    await age("cerstvy", 55_000);
    assert.deepEqual((await state(token)).body.counts, { green: 0, yellow: 0, red: 1 });

    assert.equal((await vote(code, slide.id, slide.green, "stary")).response.status, 200);
    assert.deepEqual((await state(token)).body.counts, { green: 1, yellow: 0, red: 1 });
  });

  test("ukončení: reakce se nepřijímají; nové spuštění = čisté reakce, stejný kód (stálý QR)", async () => {
    const { token, code } = await semaphoreFor("restart@example.cz");
    const slide = await slideOf(code);
    await setRunning(token, true);
    const firstRun = (await getPublic(code)).body.semaphore.runId;
    await vote(code, slide.id, slide.red, "p1");
    await vote(code, slide.id, slide.red, "p2");

    assert.equal((await setRunning(token, false)).status, 200);
    const stopped = (await getPublic(code)).body;
    assert.equal(stopped.semaphore.running, false);
    assert.equal(stopped.activeQuestion, null);
    assert.equal((await vote(code, slide.id, slide.green, "p3")).response.status, 409);

    await new Promise((resolve) => setTimeout(resolve, 5));
    await setRunning(token, true);
    const restarted = await state(token);
    assert.equal(restarted.body.publicCode, code);
    assert.deepEqual(restarted.body.counts, { green: 0, yellow: 0, red: 0 });
    assert.notEqual((await getPublic(code)).body.semaphore.runId, firstRun);
    assert.equal((await slideOf(code)).id, slide.id);
  });
});

describe("Hlasovací semafor — návaznosti", () => {
  test("neodeslaný e-mail se přizná, další pokus pošle odkaz ke stejnému semaforu", async () => {
    const working = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ name: "x", message: "výpadek" }), { status: 500, headers: { "content-type": "application/json" } })) as typeof fetch;
    try {
      assert.equal((await requestSemaphore("vypadek@example.cz")).response.status, 502);
    } finally {
      globalThis.fetch = working;
    }
    assert.equal((await requestSemaphore("vypadek@example.cz")).response.status, 200);
    assert.equal(sent.length, 1);
    const [row] = await testDb.db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(polls).where(eq(polls.email, "vypadek@example.cz"));
    assert.equal(row.count, 1);
  });

  test("semafor není „předchozí prezentace“ pro žádost o příspěvek", async () => {
    await semaphoreFor("prispevek@example.cz");
    assert.equal(await claimSupportRequest("prispevek@example.cz", "000000"), false);
    await createPoll({ title: "P", email: "prispevek@example.cz", questions: [{ text: "Q", options: [{ text: "A" }, { text: "B" }] }] });
    assert.equal(await claimSupportRequest("prispevek@example.cz", "000000"), true);
  });

  test("cizí nebo jiný tvar odpovědi semafor nepřijme", async () => {
    const { token, code } = await semaphoreFor("tvar@example.cz");
    const slide = await slideOf(code);
    await setRunning(token, true);
    assert.notEqual((await vote(code, slide.id, 99999999, "p1")).response.status, 200);
    assert.deepEqual((await state(token)).body.counts, { green: 0, yellow: 0, red: 0 });
  });
});

describe("běžná hlasování beze změny", () => {
  test("hlas u běžné otázky zůstává první (žádné přepsání), token běžného hlasování není semafor", async () => {
    const created = await createPoll({ title: "Běžné", questions: [{ text: "Q", options: [{ text: "A" }, { text: "B" }] }] });
    const token = created.body.moderatorToken as string;
    const code = created.body.publicCode as string;
    const question = (await getModerator(token)).body.questions[0];
    const { activate } = await import("./helpers/polls.ts");
    assert.equal((await activate(token, question.id)).status, 200);
    assert.equal((await vote(code, question.id, question.options[0].id, "p1")).response.status, 200);
    assert.equal((await vote(code, question.id, question.options[1].id, "p1")).response.status, 200);
    const after = (await getModerator(token)).body.questions[0];
    assert.deepEqual(after.options.map((o: { votes: number }) => o.votes), [1, 0]);
    assert.equal((await state(token)).status, 404);
    assert.equal((await getPublic(code)).body.semaphore, undefined);
  });
});
