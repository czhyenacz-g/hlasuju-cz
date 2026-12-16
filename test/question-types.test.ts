import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { jsonRequest, pngBytes, routeParams, setupTestDb, uniqueIp } from "./helpers/db.ts";
import { startMockContentApi, type MockContentApi } from "./helpers/content-api-mock.ts";
import { activate, closeQuestion, createPoll, endPoll, getContent, getFinal, getModerator, getPublic, putContent } from "./helpers/polls.ts";
import * as voteRoute from "../app/api/polls/public/[publicCode]/vote/route.ts";
import * as participantRoute from "../app/api/polls/public/[publicCode]/participant/route.ts";
import * as publicAnswersRoute from "../app/api/polls/public/[publicCode]/answers/route.ts";
import * as moderatorAnswersRoute from "../app/api/polls/moderator/[moderatorToken]/answers/route.ts";
import * as csvRoute from "../app/api/polls/moderator/[moderatorToken]/results-csv/route.ts";
import * as responsesRoute from "../app/api/polls/moderator/[moderatorToken]/responses/route.ts";
import * as imageRoute from "../app/api/polls/moderator/[moderatorToken]/question-image/route.ts";
import * as imagesRoute from "../app/api/polls/moderator/[moderatorToken]/images/route.ts";
import * as duplicateRoute from "../app/api/polls/moderator/[moderatorToken]/duplicate/route.ts";
import * as navigateRoute from "../app/api/polls/moderator/[moderatorToken]/navigate/route.ts";
import { buildResultsEmail } from "../lib/email/send-results-email.ts";
import type { Answer } from "../lib/polls/types.ts";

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

const ABC = [{ text: "Alfa" }, { text: "Beta" }, { text: "Gama" }];
type Poll = { token: string; code: string; ids: number[] };

async function poll(questions: Record<string, unknown>[], extra: Record<string, unknown> = {}): Promise<Poll> {
  const { response, body } = await createPoll({ title: "Typy", questions, ...extra });
  assert.equal(response.status, 201, JSON.stringify(body));
  return { token: body.moderatorToken, code: body.publicCode, ids: body.questionIds };
}

async function answer(code: string, questionId: number, value: unknown, participantId: string) {
  const response = await voteRoute.POST(jsonRequest("/x", "POST", { questionId, answer: value, participantId }), routeParams({ publicCode: code }));
  return { status: response.status, body: await response.json() };
}

async function get(route: { GET: (request: Request, context: never) => Promise<Response> }, params: Record<string, string>, query = "") {
  const response = await route.GET(jsonRequest(`/x?${query}`, "GET"), routeParams(params) as never);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  return { status: response.status, headers: response.headers, text, json: () => JSON.parse(text) };
}

async function optionIds(p: Poll, index = 0): Promise<number[]> {
  return (await getModerator(p.token)).body.questions[index].options.map((o: { id: number }) => o.id);
}

/** Spustí první otázku a odešle odpovědi p1, p2, … */
async function run(p: Poll, answers: Answer[]) {
  assert.equal((await activate(p.token, p.ids[0])).status, 200);
  for (const [index, value] of answers.entries()) {
    const result = await answer(p.code, p.ids[0], value, `p${index + 1}`);
    assert.equal(result.status, 200, JSON.stringify(result.body));
  }
}

async function uploadImage(token: string) {
  const form = new FormData();
  form.append("file", new File([pngBytes(1600, 900) as Uint8Array<ArrayBuffer>], "mapa.png", { type: "image/png" }));
  const response = await imagesRoute.POST(new Request("http://localhost/x", { method: "POST", body: form, headers: { "x-forwarded-for": uniqueIp() } }), routeParams({ moderatorToken: token }));
  assert.equal(response.status, 201);
  return response.json();
}

async function pinPoll(settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const p = await poll([{ text: "Kde?", questionType: "pin_on_image", settings }], extra);
  const image = await uploadImage(p.token);
  const payload = { version: 1, questions: [{ id: p.ids[0], text: "Kde?", questionType: "pin_on_image", settings, options: [], images: [image] }] };
  const saved = await putContent(p.token, payload);
  assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
  return { p, image, payload };
}

describe("vytvoření a nastavení typů", () => {
  test("všechny typy se uloží a vrátí v editoru, u účastníka i moderátora; bez typu = jedna možnost", async () => {
    const p = await poll([
      { text: "S", options: ABC },
      { text: "M", questionType: "multiple", options: ABC, settings: { minSelections: 1, maxSelections: 2 } },
      { text: "O", questionType: "open", settings: { maxLength: 100 } },
      { text: "R", questionType: "ranking", options: ABC },
      { text: "H", questionType: "rating" },
      { text: "Š", questionType: "scale", settings: { scaleMin: 1, scaleMax: 10, minLabel: "málo", maxLabel: "moc" } },
      { text: "B", questionType: "pin_on_image", settings: { maxPoints: 3 } },
    ]);
    const types = ["single", "multiple", "open", "ranking", "rating", "scale", "pin_on_image"];
    const { body: content } = await getContent(p.token);
    assert.deepEqual(content.questions.map((q: { questionType: string }) => q.questionType), types);
    assert.deepEqual(content.questions[5].settings, { scaleMin: 1, scaleMax: 10, minLabel: "málo", maxLabel: "moc" });
    assert.deepEqual((await getModerator(p.token)).body.questions.map((q: { questionType: string }) => q.questionType), types);
    await activate(p.token, p.ids[5]);
    const { body: view } = await getPublic(p.code);
    assert.equal(view.activeQuestion.questionType, "scale");
    assert.equal(view.activeQuestion.settings.maxLabel, "moc");
  });

  test("neplatné kombinace server odmítne", async () => {
    for (const question of [
      { text: "x", questionType: "neznamy", options: ABC },
      { text: "x", questionType: "multiple", options: [ABC[0]] },
      { text: "x", questionType: "ranking" },
      { text: "x", questionType: "open", options: ABC },
      { text: "x", questionType: "multiple", options: ABC, settings: { minSelections: 1, maxSelections: 4 } },
      { text: "x", questionType: "multiple", options: ABC, correctOptionIndex: 0 },
      { text: "x", questionType: "scale", settings: { scaleMin: 5, scaleMax: 5 } },
      { text: "x", questionType: "open", settings: { maxLength: 99999 } },
    ]) {
      assert.equal((await createPoll({ questions: [question] })).response.status, 400, JSON.stringify(question));
    }
  });

  test("po první odpovědi nejde změnit typ ani nastavení; před ní ano; kopie typ zachová", async () => {
    const p = await poll([{ text: "Š", questionType: "scale", settings: { scaleMin: 0, scaleMax: 10 } }, { text: "Druhá", options: ABC }]);
    const second = { id: p.ids[1], text: "Druhá", questionType: "rating", options: [] };
    const first = { id: p.ids[0], text: "Š", questionType: "scale", settings: { maxLength: 1, scaleMin: 0, scaleMax: 10 }, options: [] };
    await run(p, [{ value: 3 }]);
    for (const change of [{ settings: { scaleMin: 0, scaleMax: 5 } }, { questionType: "rating" }]) {
      assert.equal((await putContent(p.token, { version: 1, questions: [{ ...first, ...change }, second] })).response.status, 409);
    }
    const saved = await putContent(p.token, { version: 1, questions: [first, second] });
    assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.questions[1].questionType, "rating");
    assert.deepEqual(saved.body.questions[1].options, []);

    const copy = await (await duplicateRoute.POST(jsonRequest("/x", "POST", {}), routeParams({ moderatorToken: p.token }))).json();
    const copied = (await getContent(copy.moderatorToken)).body.questions;
    assert.deepEqual([copied[0].questionType, copied[0].settings.scaleMax, copied[0].voteCount], ["scale", 10, 0]);
  });
});

describe("hlasování a vyhodnocení", () => {
  test("jedna možnost: starý tvar hlasu (optionId) i nový", async () => {
    const p = await poll([{ text: "S", options: ABC }]);
    const ids = await optionIds(p);
    await run(p, [{ optionId: ids[0] }]);
    const old = await voteRoute.POST(jsonRequest("/x", "POST", { questionId: p.ids[0], optionId: ids[0], participantId: "stary" }), routeParams({ publicCode: p.code }));
    assert.equal(old.status, 200);
    const [question] = (await getModerator(p.token)).body.questions;
    assert.deepEqual(question.options.map((o: { votes: number }) => o.votes), [2, 0, 0]);
    assert.equal(question.totalVotes, 2);
  });

  test("více možností: respondenti ≠ počet vybraných odpovědí", async () => {
    const p = await poll([{ text: "M", questionType: "multiple", options: ABC, settings: { minSelections: 1, maxSelections: 2 } }]);
    const [a, b, c] = await optionIds(p);
    await run(p, [{ optionIds: [a, b] }, { optionIds: [c, a] }, { optionIds: [a] }]);
    for (const bad of [{ optionIds: [] }, { optionIds: [a, b, c] }, { optionIds: [a, a] }, { optionIds: [a, 999999] }, { optionId: a }]) {
      assert.equal((await answer(p.code, p.ids[0], bad, "zly")).status, 400);
    }
    const [question] = (await getModerator(p.token)).body.questions;
    assert.deepEqual(question.options.map((o: { votes: number }) => o.votes), [3, 1, 1]);
    assert.equal(question.totalVotes, 3);
    assert.equal(question.results.selections, 5);
  });

  test("řazení: Borda z databáze", async () => {
    const p = await poll([{ text: "R", questionType: "ranking", options: ABC }]);
    const [a, b, c] = await optionIds(p);
    await run(p, [{ optionIds: [b, a, c] }, { optionIds: [b, c, a] }, { optionIds: [a, b, c] }]);
    assert.equal((await answer(p.code, p.ids[0], { optionIds: [a, b] }, "zly")).status, 400);
    const [question] = (await getModerator(p.token)).body.questions;
    assert.equal(question.totalVotes, 3);
    assert.deepEqual(
      question.results.rows.map((r: { text: string; points: number; rank: number; firstPlaces: number; placements: number[] }) => [r.text, r.points, r.rank, r.firstPlaces, r.placements]),
      [["Beta", 5, 1, 2, [2, 1, 0]], ["Alfa", 3, 2, 1, [1, 1, 1]], ["Gama", 1, 3, 0, [0, 1, 2]]]
    );
  });

  test("hvězdičky a škála: průměr, medián, rozložení, hodnota mimo rozsah", async () => {
    const stars = await poll([{ text: "H", questionType: "rating" }]);
    await run(stars, [{ value: 5 }, { value: 4 }, { value: 1 }, { value: 5 }]);
    for (const value of [0, 6, 3.5, "5"]) assert.equal((await answer(stars.code, stars.ids[0], { value }, "zly")).status, 400);
    const rating = (await getModerator(stars.token)).body.questions[0].results;
    assert.deepEqual([rating.average, rating.median], [3.75, 4.5]);
    assert.deepEqual(rating.distribution.map((d: { count: number }) => d.count), [1, 0, 0, 1, 2]);

    const scale = await poll([{ text: "Š", questionType: "scale", settings: { scaleMin: 0, scaleMax: 10 } }]);
    await run(scale, [{ value: 0 }, { value: 10 }, { value: 8 }]);
    const results = (await getModerator(scale.token)).body.questions[0].results;
    assert.deepEqual([results.average, results.median, results.distribution.length], [6, 8, 11]);
  });

  test("opakované hlasování se nezapočítá u žádného typu a uzavřená otázka odpověď odmítne", async () => {
    const p = await poll([{ text: "O", questionType: "open" }]);
    await run(p, [{ text: "první" }]);
    assert.equal((await answer(p.code, p.ids[0], { text: "druhá" }, "p1")).status, 200);
    const page = (await get(moderatorAnswersRoute, { moderatorToken: p.token }, `questionId=${p.ids[0]}`)).json();
    assert.deepEqual(page.rows.map((r: { text: string }) => r.text), ["první"]);
    await closeQuestion(p.token, p.ids[0]);
    assert.equal((await answer(p.code, p.ids[0], { text: "pozdě" }, "p2")).status, 409);

    const state = await get(participantRoute as never, { publicCode: p.code }, "participantId=p1");
    assert.equal(state.status, 200);
    assert.deepEqual(state.json().answers[p.ids[0]], { text: "první" });
  });

  test("bez odpovědí: nuly a prázdné výpisy, export projde", async () => {
    const p = await poll([
      { text: "M", questionType: "multiple", options: ABC },
      { text: "O", questionType: "open" },
      { text: "R", questionType: "ranking", options: ABC },
      { text: "H", questionType: "rating" },
    ]);
    for (const id of p.ids) await activate(p.token, id);
    await endPoll(p.token);
    const { body } = await getFinal(p.code);
    assert.ok(body.questions.every((q: { totalVotes: number; participantAnswer: unknown }) => q.totalVotes === 0 && q.participantAnswer === null));
    assert.equal(body.questions[3].results.average, null);
    const page = (await get(moderatorAnswersRoute, { moderatorToken: p.token }, `questionId=${p.ids[1]}`)).json();
    assert.deepEqual([page.total, page.rows, page.nextCursor], [0, [], null]);
    assert.equal((await get(csvRoute, { moderatorToken: p.token })).status, 200);
  });
});

describe("otevřené odpovědi", () => {
  test("úplné znění, stránkování, řazení a doslovné hledání", async () => {
    const p = await poll([{ text: "O", questionType: "open", settings: { maxLength: 2000 } }]);
    const long = `<script>alert(1)</script>\n\nOdstavec 100% _podtržítko_\n${"Žluťoučký kůň. ".repeat(125)}`.trim();
    await run(p, [{ text: long }, ...Array.from({ length: 119 }, (_, i) => ({ text: `odpověď ${i + 2}` }))]);
    assert.equal((await answer(p.code, p.ids[0], { text: "x".repeat(2001) }, "dlouhy")).status, 400);

    const list = (query: string) => get(moderatorAnswersRoute, { moderatorToken: p.token }, `questionId=${p.ids[0]}&${query}`).then((r) => r.json());
    const texts: string[] = [];
    let cursor: number | null = null;
    do {
      const page: { rows: { text: string; label: null }[]; nextCursor: number | null; total: number } = await list(`order=oldest${cursor ? `&cursor=${cursor}` : ""}`);
      assert.equal(page.total, 120);
      assert.ok(page.rows.every((row) => row.label === null), "anonymní hlasování bez označení účastníka");
      texts.push(...page.rows.map((row) => row.text));
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(texts.length, 120);
    assert.equal(new Set(texts).size, 120);
    assert.equal(texts[0], long);
    assert.equal((await list("order=newest")).rows[0].text, "odpověď 120");

    assert.equal((await list("q=100%25")).total, 1, "% není zástupný znak");
    assert.equal((await list("q=%25")).total, 1);
    assert.equal((await list("q=_")).total, 1);
    assert.equal((await list("q=ODPOVĚĎ%20120")).total, 1);
    assert.equal((await list("q=nic-takového")).total, 0);
    for (const bad of ["order=x", "cursor=abc", `q=${"x".repeat(101)}`]) {
      assert.equal((await get(moderatorAnswersRoute, { moderatorToken: p.token }, `questionId=${p.ids[0]}&${bad}`)).status, 400);
    }

    const csv = (await get(csvRoute, { moderatorToken: p.token }, `questionId=${p.ids[0]}`)).text;
    assert.ok(csv.startsWith("﻿Číslo;Odpověď\r\n"));
    assert.ok(csv.includes(long.replace(/"/g, '""')), "v CSV je odpověď celá");
    assert.ok(csv.includes("120;odpověď 120"));
  });

  test("jména vidí jen moderátor jmenovitého hlasování, veřejně nikdy", async () => {
    const p = await poll([{ text: "O", questionType: "open" }], { requireParticipantName: true });
    await activate(p.token, p.ids[0]);
    assert.equal((await answer(p.code, p.ids[0], { text: "tajně" }, "u1")).status, 403);
    await participantRoute.POST(jsonRequest("/x", "POST", { participantId: "u1", name: "Jana Nováková" }), routeParams({ publicCode: p.code }));
    assert.equal((await answer(p.code, p.ids[0], { text: "=1+1" }, "u1")).status, 200);
    const query = `questionId=${p.ids[0]}`;
    assert.equal((await get(moderatorAnswersRoute, { moderatorToken: p.token }, query)).json().rows[0].label, "Jana Nováková");
    assert.ok((await get(csvRoute, { moderatorToken: p.token }, query)).text.includes("1;Jana Nováková;'=1+1"));

    // Účastník: před ukončením nic, po něm odpověď bez jména.
    assert.equal((await get(publicAnswersRoute, { publicCode: p.code }, query)).status, 409);
    await endPoll(p.token);
    const open = await get(publicAnswersRoute, { publicCode: p.code }, query);
    assert.equal(open.status, 200);
    assert.ok(!open.text.includes("Jana") && !open.text.includes("u1"));
    assert.ok(open.text.includes("=1+1"));
  });

  test("veřejná anketa: odpovědi až po vlastním hlasu; cizí a nespuštěná otázka nejde", async () => {
    const p = await poll([{ text: "O", questionType: "open" }], { mode: "self_service" });
    await answer(p.code, p.ids[0], { text: "ahoj" }, "v1");
    const query = `questionId=${p.ids[0]}`;
    assert.equal((await get(publicAnswersRoute, { publicCode: p.code }, query)).status, 403);
    assert.equal((await get(publicAnswersRoute, { publicCode: p.code }, `${query}&participantId=nekdo`)).status, 403);
    assert.equal((await get(publicAnswersRoute, { publicCode: p.code }, `${query}&participantId=v1`)).json().rows[0].text, "ahoj");

    const other = await poll([{ text: "X", questionType: "open" }]);
    assert.equal((await get(moderatorAnswersRoute, { moderatorToken: other.token }, query)).status, 404);
    assert.equal((await get(moderatorAnswersRoute, { moderatorToken: other.token }, `questionId=${other.ids[0]}`)).status, 404);
    assert.equal((await get(csvRoute, { moderatorToken: other.token }, query)).status, 404);
    assert.equal((await get(csvRoute, { moderatorToken: "neplatny" })).status, 404);
  });
});

describe("bod v obrázku", () => {
  test("nahrání, body, zámek obrázku, výsledky a exporty", async () => {
    const { p, image, payload } = await pinPoll({ maxPoints: 2 });
    await run(p, [{ points: [{ x: 0.123456, y: 0.9 }, { x: 0, y: 1 }] }, { points: [{ x: 0.5, y: 0.5 }] }]);
    for (const points of [[], [{ x: 1.2, y: 0 }], [{ x: 0.1, y: 0.1 }, { x: 0.1, y: 0.1 }, { x: 0.1, y: 0.1 }], [{ x: 200, y: 340 }]]) {
      assert.equal((await answer(p.code, p.ids[0], { points }, "zly")).status, 400);
    }
    const [question] = (await getModerator(p.token)).body.questions;
    assert.deepEqual([question.totalVotes, question.results.totalPoints], [2, 3]);
    assert.ok(!JSON.stringify(question).includes("0.12346"), "body nejsou v průběžně načítaném stavu");

    const query = `questionId=${p.ids[0]}`;
    const points = (await get(moderatorAnswersRoute, { moderatorToken: p.token }, query)).json();
    assert.deepEqual(points, { type: "pin_on_image", points: [{ x: 0.12346, y: 0.9 }, { x: 0, y: 1 }, { x: 0.5, y: 0.5 }] });
    const csv = (await get(csvRoute, { moderatorToken: p.token }, query)).text;
    assert.deepEqual(csv.slice(1).trim().split("\r\n"), ["Respondent;Bod;X (0–1);Y (0–1)", "1;1;0,12346;0,9", "1;2;0;1", "2;1;0,5;0,5"]);

    // Po odpovědi už obrázek vyměnit nejde.
    const other = await uploadImage(p.token);
    const changed = { ...payload, version: 2, questions: [{ ...payload.questions[0], images: [other] }] };
    assert.equal((await putContent(p.token, changed)).response.status, 409);

    // Cizí body účastník neuvidí, dokud hlasování běží.
    assert.equal((await get(publicAnswersRoute, { publicCode: p.code }, `${query}&participantId=p1`)).status, 409);
    await endPoll(p.token);
    const open = await get(publicAnswersRoute, { publicCode: p.code }, query);
    assert.equal(open.json().points.length, 3);
    assert.ok(!open.text.includes("p1"));

    // Zdroj pro PNG: jen moderátor a jen vlastní obrázek otázky.
    const proxied = await get(imageRoute, { moderatorToken: p.token }, query);
    assert.equal(proxied.status, 200);
    assert.equal(proxied.headers.get("content-type"), "image/png");
    assert.ok(image.url);
    assert.equal((await get(imageRoute, { moderatorToken: "neplatny" }, query)).status, 404);
    const stranger = await poll([{ text: "S", options: ABC }]);
    assert.equal((await get(imageRoute, { moderatorToken: stranger.token }, query)).status, 404);
    assert.equal((await get(imageRoute, { moderatorToken: stranger.token }, `questionId=${stranger.ids[0]}`)).status, 404);
  });

  test("bez obrázku nejde spustit, hlasovat ani uložit úprava; promítání se nezasekne", async () => {
    const p = await poll([{ text: "Kde?", questionType: "pin_on_image" }]);
    assert.equal((await activate(p.token, p.ids[0])).status, 409);
    const moved = await navigateRoute.POST(jsonRequest("/x", "POST", { fromSlideId: null, toSlideId: p.ids[0] }), routeParams({ moderatorToken: p.token }));
    assert.equal(moved.status, 200);
    assert.equal((await getModerator(p.token)).body.questions[0].status, "prepared");
    const saved = await putContent(p.token, { version: 1, questions: [{ id: p.ids[0], text: "Kde?", questionType: "pin_on_image", options: [] }] });
    assert.equal(saved.response.status, 400);

    const web = await poll([{ text: "Kde?", questionType: "pin_on_image" }], { mode: "self_service" });
    assert.equal((await answer(web.code, web.ids[0], { points: [{ x: 0.5, y: 0.5 }] }, "v")).status, 400);
  });
});

describe("exporty a přehledy", () => {
  test("hlasování se samými otázkami s jednou možností má původní CSV", async () => {
    const p = await poll([{ text: "S", options: ABC }]);
    const ids = await optionIds(p);
    await run(p, [{ optionId: ids[1] }]);
    const csv = (await get(csvRoute, { moderatorToken: p.token })).text;
    assert.ok(csv.startsWith("﻿Otázka;Odpověď;Hlasy;Procenta;Správná\r\n"), csv);
  });

  test("smíšené hlasování: oddíly podle typu, tabulka odpovědí a e-mail", async () => {
    const p = await poll([
      { text: "M", questionType: "multiple", options: ABC },
      { text: "Š", questionType: "scale", settings: { scaleMin: 1, scaleMax: 5, minLabel: "málo" } },
      { text: "R", questionType: "ranking", options: ABC },
      { text: "O", questionType: "open" },
    ]);
    const first = await optionIds(p, 0);
    const third = await optionIds(p, 2);
    await run(p, [{ optionIds: [first[0], first[2]] }]);
    await activate(p.token, p.ids[1]);
    await answer(p.code, p.ids[1], { value: 4 }, "p1");
    await activate(p.token, p.ids[2]);
    await answer(p.code, p.ids[2], { optionIds: [third[2], third[0], third[1]] }, "p1");
    await activate(p.token, p.ids[3]);
    await answer(p.code, p.ids[3], { text: "<b>tučně</b>" }, "p1");

    const csv = (await get(csvRoute, { moderatorToken: p.token })).text;
    for (const part of ["1. M;Více možností", "Alfa;1;100 %", "Vybraných odpovědí celkem;2", "2. Š;Hodnoticí škála", "1;málo;0;0 %", "Průměr;;4", "1;Gama;2;1;1;0;0", "4. O;Otevřená otázka", "1;<b>tučně</b>"]) {
      assert.ok(csv.includes(part), `${part}\n${csv}`);
    }
    const table = (await get(responsesRoute, { moderatorToken: p.token }, `questionId=${p.ids[2]}`)).json();
    assert.equal(table.rows[0].optionText, "1. Gama | 2. Alfa | 3. Beta");

    const view = (await getModerator(p.token)).body;
    const email = JSON.stringify(buildResultsEmail({ ...view, title: "Typy", publicCode: p.code } as never));
    assert.ok(email.includes("metodou Borda"));
    assert.ok(email.includes("průměr 4"));
    assert.ok(!email.includes("undefined") && !email.includes("NaN"));
  });

  test("finální výsledky účastníka obsahují jeho odpověď každého typu", async () => {
    const p = await poll([{ text: "M", questionType: "multiple", options: ABC }, { text: "Š", questionType: "scale" }]);
    const ids = await optionIds(p);
    await run(p, [{ optionIds: [ids[2]] }]);
    await endPoll(p.token);
    const mine = (await getFinal(p.code, "p1")).body.questions[0];
    assert.deepEqual(mine.participantAnswer, { optionIds: [ids[2]] });
    assert.equal(mine.participantSelectedOptionId, null);
    assert.equal((await getFinal(p.code, "p9")).body.questions[0].participantAnswer, null);
  });
});
