// Záloha / šablona dotazníku v XML (lib/xml.ts, lib/polls/template-xml.ts,
// GET /api/polls/moderator/[token]/template-xml, import v PollEditor).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setupTestDb, jsonRequest, routeParams } from "./helpers/db.ts";
import { createPoll, getContent, putContent, contentToPayload } from "./helpers/polls.ts";
import * as templateRoute from "../app/api/polls/moderator/[moderatorToken]/template-xml/route.ts";
import { escapeXml, parseXml, XmlParseError } from "../lib/xml.ts";
import { parseTemplateXml, pollToTemplateXml, TemplateError, templateFilename } from "../lib/polls/template-xml.ts";
import { validateCreatePollInput } from "../lib/polls/validate.ts";
import type { CreatePollQuestionInput, EditorContent, EditorQuestion } from "../lib/polls/types.ts";

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf-8");

let testDb: Awaited<ReturnType<typeof setupTestDb>>;
before(async () => {
  testDb = await setupTestDb();
});
after(async () => {
  await testDb.close();
});

/** Prezentace se všemi typy slajdů i otázek, správnými odpověďmi, odkazem a nastavením. */
const RICH_POLL = {
  title: "Školení <první pomoc> & „uvozovky“",
  requireParticipantName: true,
  questions: [
    { kind: "content", text: "Vítejte", body: "První odstavec.\n\nDruhý & <tag>.", textCenter: true, options: [] },
    { text: "Jedna možnost?", options: [{ text: "A" }, { text: "B & C" }, { text: "„D“" }], correctOptionIndex: 1, points: 3, speedBonus: true, link: { url: "https://example.com/a?b=1&c=2", label: "Zdroj", showDuringVoting: true } },
    { text: "Více možností", questionType: "multiple", options: [{ text: "1" }, { text: "2" }, { text: "3" }], settings: { minSelections: 1, maxSelections: 2 }, correctAnswer: { optionIndexes: [0, 2] } },
    { text: "Seřaďte", questionType: "ranking", options: [{ text: "první" }, { text: "druhý" }], correctAnswer: { ranking: true } },
    { text: "Otevřená", questionType: "open", options: [], settings: { maxLength: 300 }, showTimer: false },
    { text: "Hvězdičky", questionType: "rating", options: [] },
    { text: "Škála", questionType: "scale", options: [], settings: { scaleMin: 1, scaleMax: 7, minLabel: "vůbec", maxLabel: "úplně" } },
    { text: "Číslo", questionType: "number", options: [], settings: { numberMin: 0, numberMax: 100 }, correctAnswer: { min: 40, max: 50 } },
    { kind: "results", text: "", options: [], resultsQuestionIndex: 1 },
    { kind: "leaderboard", text: "Pořadí", options: [] },
  ],
};

/** Šablona → vstup pro vytvoření (stejné mapování jako editor: index otázky místo ID). */
function toCreateInput(questions: EditorQuestion[]): CreatePollQuestionInput[] {
  const indexById = new Map(questions.map((q, index) => [q.id, index]));
  return questions.map((q) => ({
    kind: q.kind,
    text: q.text,
    body: q.body,
    options: q.options.map((o) => ({ text: o.text })),
    link: q.link,
    correctOptionIndex: q.correctOptionId === null ? null : q.options.findIndex((o) => o.id === q.correctOptionId),
    correctAnswer: q.correctAnswer,
    resultsQuestionIndex: q.resultsQuestionId === null ? null : indexById.get(q.resultsQuestionId),
    points: q.points,
    speedBonus: q.speedBonus,
    questionType: q.questionType,
    settings: q.settings,
    showTimer: q.showTimer,
    textCenter: q.textCenter,
  }));
}

/** Obsah bez ID, stavů a počtů — to, co má záloha zachovat. */
function comparable(content: Pick<EditorContent, "title" | "requireParticipantName" | "questions">) {
  const position = new Map(content.questions.map((q, index) => [q.id, index]));
  return {
    title: content.title,
    requireParticipantName: content.requireParticipantName,
    questions: content.questions.map((q) => ({
      kind: q.kind,
      questionType: q.kind === "question" ? q.questionType : null,
      settings: q.kind === "question" ? q.settings : null,
      text: q.text,
      body: q.body,
      results: q.resultsQuestionId === null ? null : position.get(q.resultsQuestionId),
      points: q.points,
      speedBonus: q.speedBonus,
      showTimer: q.showTimer,
      textCenter: q.textCenter,
      link: q.link,
      options: q.options.map((o) => o.text),
      correctOption: q.correctOptionId === null ? null : q.options.findIndex((o) => o.id === q.correctOptionId),
      correctAnswer: q.correctAnswer,
    })),
  };
}

async function exportXml(token: string) {
  return templateRoute.GET(jsonRequest("/x", "GET"), routeParams({ moderatorToken: token }));
}

describe("lib/xml.ts", () => {
  test("escape + parse: entity, CDATA, komentáře, atributy v obou uvozovkách", () => {
    const root = parseXml(`\uFEFF<?xml version="1.0"?><!-- c --><a x="1 &amp; 2" y='&#x10D;'>t&lt;e&#269;<![CDATA[<raw>&]]><b/><!-- in --></a>`);
    assert.equal(root.name, "a");
    assert.deepEqual(root.attrs, { x: "1 & 2", y: "č" });
    assert.equal(root.text, "t<eč<raw>&");
    assert.equal(root.children[0].name, "b");
    assert.equal(parseXml(`<t>${escapeXml(`<"&'>`)}</t>`).text, `<"&'>`);
  });

  test("odmítne DOCTYPE (externí entity), neznámé entity a rozbité XML", () => {
    assert.throws(() => parseXml(`<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>`), XmlParseError);
    assert.throws(() => parseXml(`<a>&x;</a>`), /Neznámá entita/);
    assert.throws(() => parseXml(`<a><b></a>`), XmlParseError);
    assert.throws(() => parseXml(`<a x="1" x="2"/>`), /dvakrát/);
    assert.throws(() => parseXml(`<a/><b/>`), /další obsah/);
    assert.throws(() => parseXml(``), /prázdný/);
  });

  test("escapeXml zahodí řídicí znaky, které XML 1.0 nepovoluje", () => {
    assert.equal(escapeXml("a\u0000b\u0007c\td"), "abc\td");
  });
});

describe("export → import (round-trip přes databázi)", () => {
  test("záloha zachová všechny typy slajdů, nastavení, správné odpovědi a odkazy", async () => {
    const { response, body: created } = await createPoll(RICH_POLL);
    assert.equal(response.status, 201, JSON.stringify(created));
    const { body: original } = await getContent(created.moderatorToken);

    const exported = await exportXml(created.moderatorToken);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("Content-Type") ?? "", /application\/xml/);
    assert.match(exported.headers.get("Content-Disposition") ?? "", new RegExp(`attachment; filename="hlasuju-${original.publicCode}-\\d{4}-\\d{2}-\\d{2}\\.xml"`));
    assert.equal(exported.headers.get("Cache-Control"), "private, no-store");
    const xml = await exported.text();

    // Žádná citlivá data: token, e-mail, kód pro účastníky ani hlasy.
    assert.ok(!xml.includes(created.moderatorToken));
    assert.ok(!xml.includes(original.publicCode));
    assert.ok(!/email|voteCount|status=/i.test(xml));

    const imported = parseTemplateXml(xml);
    assert.equal(imported.skippedImages, 0);
    assert.deepEqual(comparable({ ...imported, title: imported.title }), comparable(original));

    // Šablona projde běžnou validací a nové hlasování má stejný obsah.
    const input = { title: imported.title, requireParticipantName: imported.requireParticipantName, questions: toCreateInput(imported.questions) };
    assert.equal(validateCreatePollInput(input).ok, true);
    const { body: recreated } = await createPoll(input);
    const { body: copy } = await getContent(recreated.moderatorToken);
    assert.notEqual(copy.publicCode, original.publicCode);
    assert.deepEqual(comparable(copy), comparable(original));
  });

  test("obrázky se zapíšou jen informativně a při importu se vynechají", () => {
    const content: EditorContent = {
      publicCode: "123456",
      title: null,
      pollStatus: "active",
      mode: "live",
      requireParticipantName: false,
      version: 1,
      backgroundImage: { url: "https://blob.example/bg.webp", width: 1920, height: 1080 },
      questions: [
        {
          id: 7, kind: "question", questionType: "single", settings: null, text: "S obrázkem", body: null, resultsQuestionId: null, points: 1, speedBonus: false,
          showTimer: true, textCenter: false, status: "ended", locked: true, voteCount: 12,
          images: [{ url: "https://blob.example/a.webp", width: 800, height: 600, alt: "Popis" }], link: null,
          options: [{ id: 1, text: "A" }, { id: 2, text: "B" }], correctOptionId: null, correctAnswer: null,
        },
      ],
    };
    const xml = pollToTemplateXml(content, new Date("2026-12-21T10:00:00Z"));
    assert.match(xml, /<image url="https:\/\/blob\.example\/a\.webp" width="800" height="600" alt="Popis"\/>/);
    const imported = parseTemplateXml(xml);
    assert.equal(imported.skippedImages, 2);
    assert.deepEqual(imported.questions[0].images, []);
    assert.equal(imported.questions[0].locked, false);
    assert.equal(imported.questions[0].status, "prepared");
    assert.equal(templateFilename("12 34/56", new Date("2026-12-21T10:00:00Z")), "hlasuju-123456-2026-12-21.xml");
  });

  test("export funguje i u ukončeného a upraveného hlasování", async () => {
    const { body: created } = await createPoll();
    const { body: content } = await getContent(created.moderatorToken);
    const payload = contentToPayload(content);
    payload.title = "Po úpravě";
    await putContent(created.moderatorToken, payload);
    const xml = await (await exportXml(created.moderatorToken)).text();
    assert.equal(parseTemplateXml(xml).title, "Po úpravě");
  });

  test("neplatný nebo cizí token → 404, nic se neexportuje", async () => {
    assert.equal((await exportXml("x")).status, 404);
    assert.equal((await exportXml("cizi-token-cizi-token-cizi-token-xx")).status, 404);
  });
});

describe("import — srozumitelné chyby", () => {
  const wrap = (slides: string, rootAttrs = `version="1"`) => `<?xml version="1.0"?><hlasuju-dotaznik ${rootAttrs}><slides>${slides}</slides></hlasuju-dotaznik>`;
  const q = (inner: string, attrs = "") => `<slide kind="question"${attrs}><text>Otázka</text>${inner}</slide>`;
  const twoOptions = `<options><option>A</option><option>B</option></options>`;

  const cases: [string, string, RegExp][] = [
    ["není XML", "tohle není xml", /není platné XML/],
    ["cizí kořen", `<poll version="1"/>`, /není záloha dotazníku/],
    ["jiná verze", wrap(q(twoOptions), `version="2"`), /Nepodporovaná verze/],
    ["bez slajdů", wrap(""), /žádný slajd/],
    ["neznámý typ slajdu", wrap(`<slide kind="video"><text>x</text></slide>`), /Slajd 1: neznámý typ slajdu/],
    ["neznámý typ otázky", wrap(q(twoOptions, ` type="poll"`)), /Slajd 1: neznámý typ otázky/],
    ["málo odpovědí", wrap(q(`<options><option>A</option></options>`)), /Slajd 1: otázka potřebuje 2–10 odpovědí/],
    ["prázdná odpověď", wrap(q(`<options><option>A</option><option> </option></options>`)), /odpověď je prázdná/],
    ["dvě správné u jedné možnosti", wrap(q(`<options><option correct="true">A</option><option correct="true">B</option></options>`)), /jen jednu správnou/],
    ["špatné boolean", wrap(q(twoOptions, ` speedBonus="ano"`)), /musí být true nebo false/],
    ["body mimo rozsah", wrap(q(twoOptions, ` points="500"`)), /body musí být 1–100/],
    ["výsledky dopředu", wrap(`<slide kind="results" resultsFor="2"><text/></slide>${q(twoOptions)}`), /předchozí otázku/],
    ["špatné nastavení", wrap(q(`<settings scaleMax="99"/>`, ` type="scale"`)), /Slajd 1: škála/],
    ["odkaz bez http", wrap(q(`${twoOptions}<link url="javascript:alert(1)"/>`)), /odkaz musí být platná adresa/],
    ["příliš dlouhá otázka", wrap(`<slide><text>${"x".repeat(301)}</text>${twoOptions}</slide>`), /delší než 300 znaků/],
  ];
  for (const [name, xml, error] of cases) {
    test(name, () => {
      assert.throws(() => parseTemplateXml(xml), (e: unknown) => e instanceof TemplateError && error.test(e.message));
    });
  }

  test("příliš mnoho slajdů a příliš velký soubor", () => {
    assert.throws(() => parseTemplateXml(wrap(`<slide kind="leaderboard"><text/></slide>`.repeat(61))), /nejvýš 60/);
    assert.throws(() => parseTemplateXml(" ".repeat(1024 * 1024 + 1)), /příliš velký/);
  });

  test("ručně napsaná minimální šablona projde (výchozí hodnoty)", () => {
    const imported = parseTemplateXml(wrap(q(`<options><option>Ano</option><option correct="true">Ne</option></options>`)));
    assert.equal(imported.mode, "live");
    assert.equal(imported.title, null);
    assert.equal(imported.questions[0].questionType, "single");
    assert.equal(imported.questions[0].showTimer, true);
    assert.equal(imported.questions[0].correctOptionId, imported.questions[0].options[1].id);
  });
});

describe("UI napojení", () => {
  test("editor na /vytvorit nabízí nahrání ze zálohy jen při vytváření", () => {
    const editor = read("app/vytvorit/PollEditor.tsx");
    assert.match(editor, /\{!isEdit && !selfService && \(/);
    assert.match(editor, /Nahrát ze zálohy \(XML\)/);
    assert.match(editor, /accept="\.xml,application\/xml,text\/xml"/);
    assert.match(editor, /parseTemplateXml\(await file\.text\(\)\)/);
    assert.match(editor, /setQuestions\(imported\.questions\.map\(draftFromTemplate\)\)/);
  });

  test("moderátor si zálohu stáhne z řízení i ze souhrnu", () => {
    for (const file of ["app/m/[moderatorToken]/ModeratorConsole.tsx", "app/m/[moderatorToken]/ModeratorFinalSummary.tsx"]) {
      assert.match(read(file), /href=\{`\/api\/polls\/moderator\/\$\{moderatorToken\}\/template-xml`\}/, file);
    }
  });
});
