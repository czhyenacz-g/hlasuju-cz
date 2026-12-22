// Regresní testy k reklamaci hlasování (docs/audit-hlasovani.md): body,
// opakované odeslání, souběh a shoda všech výstupů nad stejnými daty.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { jsonRequest, routeParams, setupTestDb, uniqueIp } from "./helpers/db.ts";
import { activate, closeQuestion, createPoll, endPoll, getContent, getFinal, getModerator, getPublic, putContent } from "./helpers/polls.ts";
import * as voteRoute from "../app/api/polls/public/[publicCode]/vote/route.ts";
import * as participantRoute from "../app/api/polls/public/[publicCode]/participant/route.ts";
import * as responsesRoute from "../app/api/polls/moderator/[moderatorToken]/responses/route.ts";
import * as responsesCsvRoute from "../app/api/polls/moderator/[moderatorToken]/responses-csv/route.ts";
import * as resultsCsvRoute from "../app/api/polls/moderator/[moderatorToken]/results-csv/route.ts";
import * as resetRoute from "../app/api/polls/moderator/[moderatorToken]/reset/route.ts";
import { votes } from "../db/schema.ts";
import { auditVotes } from "../lib/ops/audit-votes.ts";

let testDb: Awaited<ReturnType<typeof setupTestDb>>;
before(async () => {
  testDb = await setupTestDb();
});
after(async () => {
  await testDb.close();
});

type Question = { id: number; options: { id: number; text: string; votes: number }[]; totalVotes: number; correctCount: number | null; leaderboard: Board };
type Board = { entries: { rank: number; tied: boolean; label: string; points: number }[]; maxPoints: number } | null;

const options = (...texts: string[]) => texts.map((text) => ({ text }));

async function setup(questions: unknown[], requireParticipantName = false) {
  const { response, body } = await createPoll({ title: "Audit", questions, requireParticipantName });
  assert.equal(response.status, 201, JSON.stringify(body));
  const token: string = body.moderatorToken;
  const view = (await getModerator(token)).body as { questions: Question[] };
  return { token, code: body.publicCode as string, questions: view.questions };
}

async function send(code: string, questionId: number, answer: unknown, participantId: string) {
  const response = await voteRoute.POST(jsonRequest("/x", "POST", { questionId, answer, participantId }), routeParams({ publicCode: code }));
  return { status: response.status, body: await response.json() };
}

async function register(code: string, participantId: string, name: string) {
  const response = await participantRoute.POST(jsonRequest("/x", "POST", { participantId, name }, uniqueIp()), routeParams({ publicCode: code }));
  assert.equal(response.status, 200);
}

async function participantState(code: string, participantId: string) {
  const response = await participantRoute.GET(jsonRequest(`/x?participantId=${participantId}`, "GET"), routeParams({ publicCode: code }));
  return response.json();
}

async function responses(token: string, questionId: number, offset = 0) {
  const response = await responsesRoute.GET(jsonRequest(`/x?questionId=${questionId}&offset=${offset}`, "GET"), routeParams({ moderatorToken: token }));
  return (await response.json()) as { total: number; rows: { label: string; optionText: string; correct: boolean | null }[] };
}

/** Potlačí a vrátí diagnostické řádky `vote` zapsané během `run`. */
async function captureVoteLog(run: () => Promise<unknown>) {
  const original = { log: console.log, warn: console.warn, error: console.error };
  const lines: string[] = [];
  const capture = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  Object.assign(console, { log: capture, warn: capture, error: capture });
  try {
    await run();
  } finally {
    Object.assign(console, original);
  }
  return lines.filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("opakované odeslání", () => {
  test("druhý požadavek s jinou odpovědí: platí první a server ji vrátí", async () => {
    const { token, code, questions } = await setup([{ text: "Otázka", options: options("A", "B"), correctOptionIndex: 0 }]);
    const [q] = questions;
    await activate(token, q.id);
    const first = await send(code, q.id, { optionId: q.options[0].id }, "p1");
    assert.deepEqual(first, { status: 200, body: { ok: true, answer: { optionId: q.options[0].id }, duplicate: false } });
    // Odpověď na první požadavek se ztratila, účastník zkusí jinou možnost.
    const second = await send(code, q.id, { optionId: q.options[1].id }, "p1");
    assert.deepEqual(second, { status: 200, body: { ok: true, answer: { optionId: q.options[0].id }, duplicate: true } });
    assert.deepEqual((await participantState(code, "p1")).answers, { [q.id]: { optionId: q.options[0].id } }, "po obnovení stránky stejná odpověď");
    await closeQuestion(token, q.id);
    const view = (await getModerator(token)).body.questions[0];
    assert.equal(view.totalVotes, 1);
    assert.equal(view.correctCount, 1);
  });

  test("dvacet souběžných požadavků téhož účastníka = jeden hlas a všem stejná uložená odpověď", async () => {
    const { token, code, questions } = await setup([{ text: "Otázka", options: options("A", "B") }]);
    const [q] = questions;
    await activate(token, q.id);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => send(code, q.id, { optionId: q.options[i % 2].id }, "p1")));
    const rows = await testDb.db.select().from(votes).where(eq(votes.questionId, q.id));
    assert.equal(rows.length, 1);
    for (const result of results) assert.deepEqual([result.status, result.body.answer], [200, { optionId: rows[0].optionId }]);
    assert.equal(results.filter((result) => result.body.duplicate === false).length, 1);
  });

  test("hlas po uzavření otázky se odmítne a nic nezmění", async () => {
    const { token, code, questions } = await setup([{ text: "Otázka", options: options("A", "B") }]);
    const [q] = questions;
    await activate(token, q.id);
    await send(code, q.id, { optionId: q.options[0].id }, "p1");
    await closeQuestion(token, q.id);
    assert.equal((await send(code, q.id, { optionId: q.options[1].id }, "p2")).status, 409);
    assert.equal((await getModerator(token)).body.questions[0].totalVotes, 1);
  });

  test("nové otevření stejné otázky po vynulování pozná telefon podle openedAt", async () => {
    const { token, code, questions } = await setup([{ text: "Otázka", options: options("A", "B") }]);
    await activate(token, questions[0].id);
    const before = (await getPublic(code)).body.activeQuestion;
    await resetRoute.POST(jsonRequest("/x", "POST"), routeParams({ moderatorToken: token }));
    await activate(token, questions[0].id);
    const again = (await getPublic(code)).body.activeQuestion;
    assert.equal(again.id, before.id);
    assert.ok(before.openedAt && again.openedAt);
    assert.notEqual(again.openedAt, before.openedAt);
  });
});

describe("jmenovci", () => {
  test("„Anna (1)“ je v žebříčku, detailu odpovědí i CSV stejný člověk", async () => {
    const { token, code, questions } = await setup(
      [{ text: "Otázka", options: options("Správně", "Špatně"), correctOptionIndex: 0, points: 5 }, { kind: "leaderboard", text: "Pořadí" }],
      true
    );
    const [q] = questions;
    await register(code, "anna-a", "Anna");
    await register(code, "anna-b", "Anna");
    await register(code, "anna-c", "Anna"); // nehlasuje
    await activate(token, q.id);
    // Druhá zaregistrovaná hlasuje dřív — a jediná správně.
    await send(code, q.id, { optionId: q.options[0].id }, "anna-b");
    await send(code, q.id, { optionId: q.options[1].id }, "anna-a");
    await closeQuestion(token, q.id);

    const board = (await getModerator(token)).body.questions[1].leaderboard as NonNullable<Board>;
    const winner = board.entries.find((entry) => entry.points === 5)!.label;
    assert.equal(board.entries.length, 3);
    const detail = await responses(token, q.id);
    assert.deepEqual(detail.rows.filter((row) => row.correct).map((row) => row.label), [winner]);
    const csv = await (await responsesCsvRoute.GET(jsonRequest("/x", "GET"), routeParams({ moderatorToken: token }))).text();
    assert.ok(csv.includes(`${winner};Správně;správně`), csv);
  });
});

describe("editor po spuštění otázky", () => {
  test("číslo se správným intervalem: uložení beze změny a přidání další otázky projde", async () => {
    const { token, questions } = await setup([
      { text: "Kolik?", questionType: "number", settings: { numberMin: 0, numberMax: 100 }, correctAnswer: { min: 40, max: 60 }, options: [] },
    ]);
    await activate(token, questions[0].id);
    const content = (await getContent(token)).body;
    const [q] = content.questions;
    const unchanged = { id: q.id, text: q.text, questionType: "number", settings: q.settings, options: [], images: [], correctOptionIndex: null, correctAnswer: q.correctAnswer, points: q.points };
    const saved = await putContent(token, { version: content.version, questions: [unchanged, { text: "Další", options: options("A", "B") }] });
    assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
    const changed = await putContent(token, { version: content.version + 1, questions: [{ ...unchanged, correctAnswer: { min: 40, max: 61 } }] });
    assert.equal(changed.response.status, 409, "skutečná změna správné odpovědi se dál odmítne");
  });
});

describe("známé výsledky: 120 účastníků, různé body, souběžné hlasování", () => {
  const COUNT = 120;
  const people = Array.from({ length: COUNT }, (_, i) => ({ id: `ucastnik-${i}`, name: `U${String(i).padStart(3, "0")}`, i }));
  // Očekávání nezávislé na výpočtu aplikace.
  const correct = [(i: number) => i % 2 === 0, (i: number) => i % 3 === 0 && i % 5 !== 4, (i: number) => i < 60, (i: number) => i % 4 === 0];
  const POINTS = [1, 2, 5, 10];
  const expected = (i: number) => POINTS.reduce((sum, points, k) => sum + (correct[k](i) ? points : 0), 0);

  test("body, počty, úspěšnost a exporty se shodují ve všech pohledech", async () => {
    const { token, code, questions } = await setup(
      [
        { text: "Q1", options: options("dobře", "špatně"), correctOptionIndex: 0, points: 1 },
        { text: "Q2", options: options("špatně", "dobře"), correctOptionIndex: 1, points: 2 },
        { text: "Průzkum bez bodů", options: options("Ano", "Ne") },
        { kind: "leaderboard", text: "Průběžně" },
        { text: "Q3", options: options("x", "y", "dobře"), correctOptionIndex: 2, points: 5 },
        { text: "Q4", questionType: "multiple", options: options("a+", "b", "c+"), correctAnswer: { optionIndexes: [0, 2] }, points: 10 },
        { kind: "leaderboard", text: "Konečně" },
      ],
      true
    );
    const [q1, q2, survey, , q3, q4] = questions;
    for (const person of people) await register(code, person.id, person.name);

    const answers: [Question, (i: number) => unknown | null][] = [
      [q1, (i) => ({ optionId: q1.options[correct[0](i) ? 0 : 1].id })],
      // i % 5 === 4 otázku přeskočí.
      [q2, (i) => (i % 5 === 4 ? null : { optionId: q2.options[correct[1](i) ? 1 : 0].id })],
      [survey, (i) => ({ optionId: survey.options[i % 2].id })],
      [q3, (i) => ({ optionId: q3.options[correct[2](i) ? 2 : i % 2].id })],
      // Částečně správně (jen jedna ze dvou) i něco navíc = 0 bodů.
      [q4, (i) => ({ optionIds: (correct[3](i) ? [2, 0] : i % 4 === 1 ? [0] : [0, 1, 2]).map((k) => q4.options[k].id) })],
    ];
    for (const [question, answerOf] of answers) {
      await activate(token, question.id);
      const sent = people.flatMap((person) => {
        const answer = answerOf(person.i);
        // Každý sedmý klikne dvakrát.
        return answer === null ? [] : Array.from({ length: person.i % 7 === 0 ? 2 : 1 }, () => send(code, question.id, answer, person.id));
      });
      for (const result of await Promise.all(sent)) assert.equal(result.status, 200);
      await closeQuestion(token, question.id);
    }

    const live = (await getModerator(token)).body;
    await endPoll(token);
    const ended = (await getModerator(token)).body;
    assert.deepEqual(ended.questions, live.questions, "průběžný a konečný výsledek stejný");
    assert.equal(ended.uniqueParticipants, COUNT);

    const final = ended.questions.at(-1).leaderboard as NonNullable<Board>;
    assert.equal(final.maxPoints, 18);
    assert.equal(final.entries.length, COUNT);
    for (const entry of final.entries) assert.equal(entry.points, expected(Number(entry.label.slice(1))), entry.label);
    assert.equal(final.entries.find((e) => e.label === "U000")!.points, 18, "100 % správně");
    assert.equal(final.entries.find((e) => e.label === "U061")!.points, 0, "0 % správně");
    for (const entry of final.entries) assert.equal(entry.rank, 1 + people.filter((p) => expected(p.i) > entry.points).length);

    // Průběžný žebříček nezahrnuje otázky za ním.
    const middle = ended.questions[3].leaderboard as NonNullable<Board>;
    assert.equal(middle.maxPoints, 3);
    for (const entry of middle.entries) {
      const i = Number(entry.label.slice(1));
      assert.equal(entry.points, (correct[0](i) ? 1 : 0) + (correct[1](i) ? 2 : 0));
    }

    // Součty se shodují: moderátor × účastník × detail odpovědí × CSV.
    const participantView = (await getFinal(code, "ucastnik-0")).body;
    const csv = await (await resultsCsvRoute.GET(jsonRequest("/x", "GET"), routeParams({ moderatorToken: token }))).text();
    let detailPoints = 0;
    for (const [index, [question, answerOf]] of answers.entries()) {
      const seen = ended.questions.find((q: Question) => q.id === question.id) as Question;
      const mine = participantView.questions[index];
      const total = people.filter((p) => answerOf(p.i) !== null).length;
      assert.equal(seen.totalVotes, total);
      assert.equal(mine.totalVotes, total);
      assert.deepEqual(mine.options, seen.options);
      assert.deepEqual(mine.participantAnswer, answerOf(0));
      const rows = [...(await responses(token, question.id)).rows, ...(await responses(token, question.id, 100)).rows];
      assert.equal(rows.length, total);
      const k = [0, 1, -1, 2, 3][index];
      if (k === -1) {
        assert.equal(seen.correctCount, null);
        assert.ok(rows.every((row) => row.correct === null));
        continue;
      }
      const right = people.filter((p) => correct[k](p.i)).length;
      assert.equal(seen.correctCount, right);
      assert.equal(rows.filter((row) => row.correct).length, right);
      assert.ok(csv.includes(`Správně odpovědělo;${right}`));
      detailPoints += right * POINTS[k];
    }
    assert.equal(final.entries.reduce((sum, e) => sum + e.points, 0), detailPoints);
  });

  test("kontrolní skript nad stejnými daty nic nenajde, poškozený záznam ano", async () => {
    const clean = await auditVotes(testDb.db as never);
    assert.deepEqual(clean.problems, {}, JSON.stringify(clean));
    assert.ok(clean.checked.votes > 500);
    const { token, code, questions } = await setup([{ text: "Otázka", options: options("A", "B") }, { text: "Jiná", options: options("C", "D") }]);
    await activate(token, questions[0].id);
    await send(code, questions[0].id, { optionId: questions[0].options[0].id }, "p1");
    // Hlas pro možnost cizí otázky (aplikací nevznikne).
    await testDb.db.update(votes).set({ optionId: questions[1].options[0].id }).where(eq(votes.questionId, questions[0].id));
    const broken = await auditVotes(testDb.db as never);
    assert.equal(broken.problems.invalid_answer?.count, 1);
    assert.ok(broken.problems.option_sum_mismatch);
    assert.doesNotMatch(JSON.stringify(broken), /"p1"|ucastnik|U0/, "bez identifikátorů účastníků");
    await testDb.db.delete(votes).where(eq(votes.questionId, questions[0].id));
  });
});

describe("diagnostika", () => {
  test("přijetí, duplicita i odmítnutí jdou dohledat, bez obsahu odpovědi a ID účastníka", async () => {
    const { token, code, questions } = await setup([{ text: "Otázka", questionType: "open", options: [] }]);
    const [q] = questions;
    await activate(token, q.id);
    const log = await captureVoteLog(async () => {
      await send(code, q.id, { text: "tajny-text" }, "tajne-id");
      await send(code, q.id, { text: "tajny-text" }, "tajne-id");
      await send(code, q.id, { text: "jiny-text" }, "tajne-id");
      await send(code, q.id, { text: "" }, "p2");
      await closeQuestion(token, q.id);
      await send(code, q.id, { text: "pozdě" }, "p3");
    });
    assert.deepEqual(
      log.map((line) => [line.event, line.outcome, line.reason]),
      [
        ["vote", "stored", undefined],
        ["vote", "duplicate", undefined],
        ["vote", "duplicate_different", undefined],
        ["vote", "rejected", "invalid_answer"],
        ["vote", "rejected", "question_not_active"],
      ]
    );
    assert.ok(log.every((line) => line.questionId === q.id));
    assert.doesNotMatch(JSON.stringify(log), /tajn|text|pozdě/);
  });
});
