import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { jsonRequest, pngBytes, routeParams, setupTestDb, uniqueIp } from "./helpers/db.ts";
import { startMockContentApi, type MockContentApi } from "./helpers/content-api-mock.ts";
import { activate, closeQuestion, createPoll, endPoll, getContent, getFinal, getModerator, getPublic, putContent } from "./helpers/polls.ts";
import * as voteRoute from "../app/api/polls/public/[publicCode]/vote/route.ts";
import * as csvRoute from "../app/api/polls/moderator/[moderatorToken]/results-csv/route.ts";
import * as responsesRoute from "../app/api/polls/moderator/[moderatorToken]/responses/route.ts";
import * as imagesRoute from "../app/api/polls/moderator/[moderatorToken]/images/route.ts";
import * as duplicateRoute from "../app/api/polls/moderator/[moderatorToken]/duplicate/route.ts";
import { evaluateAnswer, validateCorrectAnswer } from "../lib/polls/question-types/correct.ts";
import { computeNumberResults } from "../lib/polls/question-types/results.ts";
import { validateCreatePollInput } from "../lib/polls/validate.ts";

let testDb: Awaited<ReturnType<typeof setupTestDb>>;
let api: MockContentApi;
before(async () => {
  testDb = await setupTestDb();
  api = await startMockContentApi();
});
after(async () => {
  await api.close();
  await testDb.close();
});

const ABCD = [{ text: "Alfa" }, { text: "Beta" }, { text: "Gama" }, { text: "Delta" }];
type Poll = { token: string; code: string; ids: number[] };

async function poll(questions: Record<string, unknown>[], extra: Record<string, unknown> = {}): Promise<Poll> {
  const { response, body } = await createPoll({ title: "Kvíz", questions, ...extra });
  assert.equal(response.status, 201, JSON.stringify(body));
  return { token: body.moderatorToken, code: body.publicCode, ids: body.questionIds };
}

async function answer(code: string, questionId: number, value: unknown, participantId: string) {
  const response = await voteRoute.POST(jsonRequest("/x", "POST", { questionId, answer: value, participantId }), routeParams({ publicCode: code }));
  return { status: response.status, body: await response.json() };
}

async function optionIds(p: Poll, index = 0): Promise<number[]> {
  return (await getModerator(p.token)).body.questions[index].options.map((o: { id: number }) => o.id);
}

async function uploadImage(token: string) {
  const form = new FormData();
  form.append("file", new File([pngBytes(1600, 900) as Uint8Array<ArrayBuffer>], "mapa.png", { type: "image/png" }));
  const response = await imagesRoute.POST(new Request("http://localhost/x", { method: "POST", body: form, headers: { "x-forwarded-for": uniqueIp() } }), routeParams({ moderatorToken: token }));
  assert.equal(response.status, 201);
  return response.json();
}

const bad = (question: Record<string, unknown>) => validateCreatePollInput({ questions: [{ text: "Q", ...question }] });

describe("správné odpovědi — čisté funkce", () => {
  const ids = [11, 12, 13, 14];
  const q = (questionType: string, correctAnswer: unknown) => ({ questionType, correctOptionId: null, correctAnswer, optionIds: ids }) as Parameters<typeof evaluateAnswer>[0];

  test("více možností: body jen za přesnou shodu (všechny správné, žádná navíc, pořadí výběru nehraje roli)", () => {
    const question = q("multiple", { optionIndexes: [0, 2] });
    assert.equal(evaluateAnswer(question, { optionIds: [13, 11] }), true);
    assert.equal(evaluateAnswer(question, { optionIds: [11] }), false, "chybí jedna správná");
    assert.equal(evaluateAnswer(question, { optionIds: [11, 13, 14] }), false, "jedna navíc");
    assert.equal(evaluateAnswer(question, null), false, "neodpověděl");
    assert.equal(evaluateAnswer(q("multiple", null), { optionIds: [11] }), null, "bez správné odpovědi se nehodnotí");
  });

  test("seřazení: jen celé pořadí z editoru", () => {
    const question = q("ranking", { ranking: true });
    assert.equal(evaluateAnswer(question, { optionIds: [11, 12, 13, 14] }), true);
    assert.equal(evaluateAnswer(question, { optionIds: [11, 12, 14, 13] }), false);
  });

  test("bod v obrázku: uvnitř obdélníku včetně okraje", () => {
    const question = q("pin_on_image", { area: { x: 0.2, y: 0.2, width: 0.3, height: 0.1 } });
    assert.equal(evaluateAnswer(question, { points: [{ x: 0.35, y: 0.25 }] }), true);
    assert.equal(evaluateAnswer(question, { points: [{ x: 0.5, y: 0.3 }] }), true, "roh");
    assert.equal(evaluateAnswer(question, { points: [{ x: 0.51, y: 0.25 }] }), false);
  });

  test("číslo: interval včetně mezí", () => {
    const question = q("number", { min: 50, max: 60 });
    assert.deepEqual([49, 50, 55, 60, 61].map((value) => evaluateAnswer(question, { value })), [false, true, true, true, false]);
  });

  test("ověření vstupu z editoru", () => {
    assert.equal(validateCorrectAnswer("multiple", { optionIndexes: [] }, 4, null).ok, false);
    assert.equal(validateCorrectAnswer("multiple", { optionIndexes: [0, 4] }, 4, null).ok, false, "index mimo");
    assert.equal(validateCorrectAnswer("multiple", { optionIndexes: [0, 1, 2] }, 4, { minSelections: 1, maxSelections: 2 }).ok, false, "víc správných, než jde vybrat");
    assert.deepEqual(validateCorrectAnswer("multiple", { optionIndexes: [2, 0] }, 4, null), { ok: true, value: { optionIndexes: [0, 2] } });
    assert.equal(validateCorrectAnswer("pin_on_image", { area: { x: 0.9, y: 0, width: 0.2, height: 0.1 } }, 0, null).ok, false, "přesah");
    assert.equal(validateCorrectAnswer("pin_on_image", { area: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 } }, 0, { maxPoints: 3 }).ok, false, "víc bodů");
    assert.equal(validateCorrectAnswer("number", { min: 60, max: 50 }, 0, { numberMin: 0, numberMax: 100 }).ok, false);
    assert.equal(validateCorrectAnswer("number", { min: 50, max: 500 }, 0, { numberMin: 0, numberMax: 400 }).ok, false, "mimo rozmezí");
    assert.equal(validateCorrectAnswer("number", { min: 5.5, max: 6 }, 0, null).ok, false, "jen celá čísla");
    assert.equal(validateCorrectAnswer("open", { ranking: true }, 0, null).ok, false);
  });

  test("validace otázky: správná odpověď jen u typů, které ji umí, a jen platná", () => {
    assert.equal(bad({ questionType: "open", correctAnswer: { ranking: true } }).ok, false);
    assert.equal(bad({ options: ABCD, correctAnswer: { optionIndexes: [0] } }).ok, false, "jedna možnost má correctOptionIndex");
    assert.equal(bad({ questionType: "multiple", options: ABCD, correctOptionIndex: 0 }).ok, false);
    assert.equal(bad({ questionType: "number", settings: { numberMin: 10, numberMax: 5 } }).ok, false, "od > do");
    assert.equal(bad({ questionType: "number", settings: { numberMin: 0, numberMax: 2_000_000_000 } }).ok, false, "nad miliardu");
    assert.equal(bad({ kind: "content", correctAnswer: { ranking: true } }).ok, false);
    const ok = bad({ questionType: "number", settings: { numberMin: 5, numberMax: 400 }, correctAnswer: { min: 50, max: 60 }, speedBonus: true });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.value.questions[0].speedBonus, true, "bonus jde i u čísla");
  });

  test("rozložení čísel: velké rozmezí ve 20 sloupcích, průměr a medián", () => {
    const result = computeNumberResults(
      [
        { value: 5, count: 1 },
        { value: 55, count: 2 },
        { value: 400, count: 1 },
      ],
      5,
      400,
      20
    );
    assert.equal(result.bins.length, 20);
    assert.deepEqual(result.bins[0], { from: 5, to: 24, count: 1 });
    assert.equal(result.bins[2].count, 2);
    assert.equal(result.bins[19].to, 400);
    assert.equal(result.bins[19].count, 1);
    assert.equal(result.average, (5 + 110 + 400) / 4);
    assert.equal(result.median, 55);
    const small = computeNumberResults([], 1, 10, 20);
    assert.equal(small.bins.length, 10, "malé rozmezí = sloupec na číslo");
    assert.equal(small.average, null);
  });
});

describe("správné odpovědi — v hlasování", () => {
  test("kvíz: body do žebříčku a bonus za rychlost u více možností, seřazení a čísla; správně až po uzavření", async () => {
    const p = await poll([
      { text: "Které jsou produkty?", questionType: "multiple", options: ABCD, correctAnswer: { optionIndexes: [0, 2] }, points: 2 },
      { text: "Seřaďte", questionType: "ranking", options: ABCD.slice(0, 3), correctAnswer: { ranking: true } },
      { text: "Kolik zákazníků?", questionType: "number", settings: { numberMin: 5, numberMax: 400 }, correctAnswer: { min: 50, max: 60 }, speedBonus: true },
      { kind: "leaderboard", text: "Pořadí" },
    ]);
    const [multi, ranking] = [await optionIds(p, 0), await optionIds(p, 1)];

    await activate(p.token, p.ids[0]);
    const open = await getPublic(p.code);
    assert.equal(open.body.activeQuestion.questionType, "multiple");
    assert.ok(!open.text.includes("optionIndexes"), "během hlasování se správná odpověď neposílá");
    assert.equal((await answer(p.code, p.ids[0], { optionIds: [multi[2], multi[0]] }, "anna")).status, 200);
    assert.equal((await answer(p.code, p.ids[0], { optionIds: [multi[0]] }, "bob")).status, 200);
    assert.equal((await answer(p.code, p.ids[0], { optionIds: [multi[0], multi[2], multi[3]] }, "cyril")).status, 200);
    await closeQuestion(p.token, p.ids[0]);
    const closed = (await getPublic(p.code)).body.closedQuestion;
    assert.deepEqual(closed.correctAnswer, { optionIndexes: [0, 2] });
    assert.equal(closed.questionType, "multiple");

    await activate(p.token, p.ids[1]);
    assert.equal((await answer(p.code, p.ids[1], { optionIds: ranking }, "bob")).status, 200);
    assert.equal((await answer(p.code, p.ids[1], { optionIds: [...ranking].reverse() }, "anna")).status, 200);
    await closeQuestion(p.token, p.ids[1]);

    await activate(p.token, p.ids[2]);
    assert.equal((await answer(p.code, p.ids[2], { value: 401 }, "x")).status, 400, "mimo rozmezí");
    assert.equal((await answer(p.code, p.ids[2], { value: 55.5 }, "x")).status, 400, "jen celá čísla");
    assert.equal((await answer(p.code, p.ids[2], { value: 70 }, "anna")).status, 200);
    assert.equal((await answer(p.code, p.ids[2], { value: 60 }, "cyril")).status, 200);
    assert.equal((await answer(p.code, p.ids[2], { value: 50 }, "bob")).status, 200);
    await closeQuestion(p.token, p.ids[2]);

    const view = (await getModerator(p.token)).body;
    assert.deepEqual(view.questions.slice(0, 3).map((q: { correctCount: number }) => q.correctCount), [1, 1, 2]);
    const number = view.questions[2];
    assert.equal(number.results.type, "number");
    assert.equal(number.results.median, 60);
    assert.deepEqual(number.fastest.map((f: { label: string; bonus: number }) => f.bonus), [3, 2], "bonus jen pro správné, v pořadí příchodu");
    // anna: 2 (více možností) · bob: 1 (seřazení) + 1 + 2 (číslo, druhý) · cyril: 1 + 3 (číslo, první)
    const board = view.questions[3].leaderboard;
    assert.equal(board.scoredQuestions, 3);
    assert.deepEqual(
      board.entries.map((e: { label: string; points: number }) => e.points),
      [4, 4, 2]
    );

    const csv = await csvRoute.GET(jsonRequest("/x", "GET"), routeParams({ moderatorToken: p.token }));
    const text = await csv.text();
    assert.match(text, /Správná odpověď;50–60/);
    assert.match(text, /Správně odpovědělo;2/);
    const responses = await responsesRoute.GET(jsonRequest(`/x?questionId=${p.ids[2]}&offset=0`, "GET"), routeParams({ moderatorToken: p.token }));
    const rows = (await responses.json()).rows as { correct: boolean | null }[];
    assert.deepEqual(rows.map((row) => row.correct).sort(), [false, true, true]);

    await endPoll(p.token);
    const final = (await getFinal(p.code, "bob")).body;
    assert.deepEqual(final.questions[2].correctAnswer, { min: 50, max: 60 });
  });

  test("bod v obrázku: správná oblast, vyhodnocení a zámek po spuštění; kopie hlasování si oblast nese", async () => {
    const p = await poll([{ text: "Kde je Praha?", questionType: "pin_on_image", settings: { maxPoints: 1 } }]);
    const image = await uploadImage(p.token);
    const area = { x: 0.4, y: 0.3, width: 0.2, height: 0.2 };
    const question = { id: p.ids[0], text: "Kde je Praha?", questionType: "pin_on_image", settings: { maxPoints: 1 }, options: [], images: [image], correctAnswer: { area }, points: 1 };
    assert.equal((await putContent(p.token, { version: 1, questions: [{ ...question, settings: { maxPoints: 2 } }] })).response.status, 400, "víc bodů = bez oblasti");
    const saved = await putContent(p.token, { version: 1, questions: [question] });
    assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
    assert.deepEqual((await getContent(p.token)).body.questions[0].correctAnswer, { area });

    await activate(p.token, p.ids[0]);
    assert.equal((await answer(p.code, p.ids[0], { points: [{ x: 0.5, y: 0.4 }] }, "in")).status, 200);
    assert.equal((await answer(p.code, p.ids[0], { points: [{ x: 0.9, y: 0.9 }] }, "out")).status, 200);
    await closeQuestion(p.token, p.ids[0]);
    assert.equal((await getModerator(p.token)).body.questions[0].correctCount, 1);

    // Spuštěnou otázku nejde přeznačit (zpětně by se změnilo vyhodnocení).
    const content = (await getContent(p.token)).body;
    const moved = { ...question, correctAnswer: { area: { ...area, x: 0.1 } } };
    const rejected = await putContent(p.token, { version: content.version, questions: [moved] });
    assert.equal(rejected.response.status, 409);
    assert.equal(rejected.body.code, "invalid_change");
    assert.equal((await putContent(p.token, { version: content.version, questions: [question] })).response.status, 200, "beze změny projde");

    const copy = await duplicateRoute.POST(jsonRequest("/x", "POST"), routeParams({ moderatorToken: p.token }));
    const copyToken = (await copy.json()).moderatorToken;
    assert.deepEqual((await getContent(copyToken)).body.questions[0].correctAnswer, { area });
  });

  test("dosavadní hlasování beze správných odpovědí se nemění", async () => {
    const p = await poll([{ text: "Názor?", questionType: "multiple", options: ABCD }]);
    await activate(p.token, p.ids[0]);
    const ids = await optionIds(p);
    assert.equal((await answer(p.code, p.ids[0], { optionIds: [ids[1]] }, "a")).status, 200);
    await closeQuestion(p.token, p.ids[0]);
    const q = (await getModerator(p.token)).body.questions[0];
    assert.equal(q.correctAnswer, null);
    assert.equal(q.correctCount, null);
    assert.equal((await getPublic(p.code)).body.closedQuestion.correctAnswer, null);
  });
});
