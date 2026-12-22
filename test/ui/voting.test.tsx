// Chování formuláře odpovědi v prohlížeči (jsdom): výběr nikdy neodesílá,
// úspěch se hlásí jen po potvrzení serveru. Běží zvlášť (npm run test:ui),
// protože serverové testy používají React bez klientských hooků.
import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { dom } from "./dom.ts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import AnswerForm from "../../components/question-types/AnswerForm.tsx";
import PublicPoll from "../../components/PublicPoll.tsx";
import PollParticipant from "../../app/[publicCode]/PollParticipant.tsx";
import { sendVote } from "../../lib/send-vote.ts";
import { QUESTION_TYPES } from "../../lib/polls/question-types/catalog.ts";

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  dom.window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const wait = (ms = 0) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
const render = (element: Parameters<typeof root.render>[0]) => act(async () => root.render(element));
const click = (element: Element | null | undefined) => {
  assert.ok(element, "prvek existuje");
  return act(async () => (element as HTMLElement).click());
};
const submitButton = () => [...container.querySelectorAll("button")].find((button) => /Odeslat odpověď|Odesílám/.test(button.textContent ?? ""));
const inputs = () => [...container.querySelectorAll<HTMLInputElement>("input[type=radio], input[type=checkbox]")];

const IMAGE = { url: "/x.png", width: 100, height: 100, alt: null };
const question = (questionType = "single", id = 7, openedAt = "2026-01-01T10:00:00.000Z") => ({
  id,
  text: "Otázka",
  questionType,
  settings: null,
  images: questionType === "pin_on_image" ? [IMAGE] : [],
  link: null,
  options: [
    { id: 71, text: "První" },
    { id: 72, text: "Druhá" },
    { id: 73, text: "Třetí" },
  ],
  openedAt,
});

describe("formulář odpovědi", () => {
  test("jedna možnost: výběr, změna výběru, odeslání až tlačítkem a jen poslední volba", async () => {
    const sent: unknown[] = [];
    await render(createElement(AnswerForm, { question: question() as never, disabled: false, onSubmit: (answer: unknown) => sent.push(answer) }));
    assert.equal(submitButton()!.disabled, true, "bez výběru nejde odeslat");
    await click(inputs()[0]);
    assert.deepEqual([sent, inputs().map((input) => input.checked)], [[], [true, false, false]]);
    await click(container.querySelectorAll("label")[1]);
    assert.deepEqual([sent, inputs().map((input) => input.checked)], [[], [false, true, false]]);
    await click(submitButton());
    assert.deepEqual(sent, [{ optionId: 72 }]);
  });

  test("žádný typ otázky neodesílá výběrem, Enterem ani odesláním formuláře", async () => {
    for (const { type } of QUESTION_TYPES) {
      const sent: unknown[] = [];
      await render(createElement(AnswerForm, { key: type, question: question(type) as never, disabled: false, onSubmit: (answer: unknown) => sent.push(answer) }));
      assert.equal(container.querySelector("form"), null, `${type}: žádné implicitní odeslání`);
      assert.ok(submitButton(), type);
      assert.equal([...container.querySelectorAll("button")].filter((button) => button.type !== "button").length, 0, type);
      for (const element of container.querySelectorAll("input, textarea, label, button")) {
        if (element === submitButton()) continue;
        await click(element);
        await act(async () => void element.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
      }
      assert.deepEqual(sent, [], type);
    }
  });
});

/** Napodobený server: `vote` určuje chování odeslání, `state` veřejný stav. */
type Server = {
  poll: Record<string, unknown>;
  answers: Record<string, unknown>;
  results?: unknown;
  resultsFail?: boolean;
  vote: (body: { questionId: number; answer: unknown }, signal: AbortSignal) => Promise<Response> | Response;
  votes: { questionId: number; answer: unknown }[];
};
function serve(overrides: Partial<Server>): Server {
  const server: Server = {
    poll: { title: null, pollStatus: "active", mode: "live", requireParticipantName: false, activeQuestion: question(), closedQuestion: null, slide: null },
    answers: {},
    votes: [],
    vote: (body) => Response.json({ ok: true, answer: body.answer, duplicate: false }),
    ...overrides,
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/vote")) {
      const body = JSON.parse(String(init!.body));
      server.votes.push({ questionId: body.questionId, answer: body.answer });
      return server.vote(body, init!.signal!);
    }
    if (url.includes("/participant?")) return Response.json({ name: null, answers: server.answers });
    if (url.includes("/final-results")) {
      if (server.resultsFail) throw new TypeError("offline");
      return server.results ? Response.json(server.results) : Response.json({ error: "x" }, { status: 403 });
    }
    return Response.json(server.poll);
  }) as typeof fetch;
  return server;
}
const text = () => container.textContent ?? "";
/** Počká na další dotaz na stav (interval 2,5 s). */
const nextPoll = () => wait(2700);

async function openParticipant(server: Partial<Server>) {
  const running = serve(server);
  await render(createElement(PollParticipant, { publicCode: "123456" }));
  await wait(20);
  return running;
}

describe("telefon účastníka", () => {
  test("výběr nic neposílá; dvojklik na Odeslat = jeden požadavek; potvrzení až po odpovědi serveru", async () => {
    let answer!: (response: Response) => void;
    const server = await openParticipant({ vote: () => new Promise<Response>((resolve) => (answer = resolve)) });
    await click(inputs()[0]);
    await click(inputs()[1]);
    assert.equal(server.votes.length, 0);
    await act(async () => {
      submitButton()!.click();
      submitButton()!.click();
    });
    assert.deepEqual(server.votes, [{ questionId: 7, answer: { optionId: 72 } }]);
    assert.equal(submitButton()!.disabled, true);
    assert.doesNotMatch(text(), /zaznamenán/);
    await act(async () => answer(Response.json({ ok: true, answer: { optionId: 72 }, duplicate: false })));
    assert.match(text(), /Hlas byl zaznamenán.*Druhá/);
  });

  test("výpadek spojení: žádné potvrzení, výběr zůstane, opakování projde", async () => {
    let fail = true;
    const server = await openParticipant({
      vote: (body) => {
        if (fail) throw new TypeError("Failed to fetch");
        return Response.json({ ok: true, answer: body.answer, duplicate: false });
      },
    });
    await click(inputs()[2]);
    await click(submitButton());
    await wait(20);
    assert.match(text(), /nevíme, jestli odpověď dorazila/);
    assert.doesNotMatch(text(), /zaznamenán/);
    assert.equal(inputs()[2].checked, true);
    fail = false;
    await click(submitButton());
    assert.equal(server.votes.length, 2);
    assert.match(text(), /Hlas byl zaznamenán.*Třetí/);
  });

  test("hlas dorazil, ale odpověď serveru se ztratila: potvrzení se dotáhne ze serveru", async () => {
    const server = await openParticipant({});
    server.vote = (body) => {
      server.answers = { [body.questionId]: body.answer };
      throw new TypeError("Failed to fetch");
    };
    await click(inputs()[0]);
    await click(submitButton());
    await wait(20);
    assert.match(text(), /Hlas byl zaznamenán.*První/);
  });

  test("platí dřívější odpověď: ukáže se uložená, ne ta nově odeslaná", async () => {
    await openParticipant({ vote: () => Response.json({ ok: true, answer: { optionId: 71 }, duplicate: true }) });
    await click(inputs()[1]);
    await click(submitButton());
    assert.match(text(), /První/);
    assert.doesNotMatch(text(), /Druhá/);
    assert.match(text(), /Platí ta první/);
  });

  test("chyba serveru ani cizí stránka místo odpovědi se nehlásí jako úspěch", async () => {
    await openParticipant({ vote: () => new Response("<html>Wi-Fi</html>", { status: 200 }) });
    await click(inputs()[1]);
    await click(submitButton());
    assert.doesNotMatch(text(), /zaznamenán/);
    assert.match(text(), /Odešlete ji prosím znovu/);
  });

  test("zaseknutý požadavek nezamkne další otázku a jeho chyba se u ní neukáže", async () => {
    let fail!: (error: Error) => void;
    const server = await openParticipant({ vote: () => new Promise<Response>((_, reject) => (fail = reject)) });
    await click(inputs()[0]);
    await click(submitButton());
    server.poll = { ...server.poll, activeQuestion: question("single", 8) };
    await nextPoll();
    await click(inputs()[1]);
    assert.equal(submitButton()!.disabled, false, "další otázka jde odeslat");
    await act(async () => fail(new TypeError("Failed to fetch")));
    await wait(20);
    assert.doesNotMatch(text(), /nevíme/);
    assert.equal(inputs()[1].checked, true);
  });

  test("uzavřená otázka bez odpovědi: účastník se to dozví", async () => {
    const server = await openParticipant({});
    await click(inputs()[0]); // vybral, ale neodeslal
    server.poll = { ...server.poll, activeQuestion: null, closedQuestion: { ...question(), correctOptionId: 71, correctAnswer: null } };
    await nextPoll();
    assert.match(text(), /nemáme odpověď/);
    assert.equal(server.votes.length, 0);
  });

  test("stejná otázka spuštěná znovu po vynulování: formulář se vrátí", async () => {
    const server = await openParticipant({ answers: { 7: { optionId: 71 } } });
    assert.match(text(), /zaznamenán/);
    server.answers = {};
    server.poll = { ...server.poll, activeQuestion: question("single", 7, "2026-01-01T11:00:00.000Z") };
    await nextPoll();
    await wait(20);
    assert.doesNotMatch(text(), /zaznamenán/);
    assert.ok(submitButton());
  });
});

describe("veřejná anketa a widget", () => {
  const poll = { title: null, pollStatus: "active", mode: "self_service", requireParticipantName: false, activeQuestion: question(), closedQuestion: null };
  async function open(server: Partial<Server>) {
    const running = serve({ poll, ...server });
    await render(createElement(PublicPoll, { publicCode: "123456", embed: true }));
    await wait(20);
    return running;
  }

  test("výběr neodesílá; uložený hlas s nenačtenými výsledky není hlášen jako chyba", async () => {
    const server = await open({});
    await click(inputs()[1]);
    assert.equal(server.votes.length, 0);
    server.resultsFail = true;
    await click(submitButton());
    await wait(20);
    assert.deepEqual(server.votes, [{ questionId: 7, answer: { optionId: 72 } }]);
    assert.match(text(), /váš hlas je započítaný.*Výsledky se teď nepodařilo načíst/);
  });

  test("výpadek při odeslání: formulář i výběr zůstanou", async () => {
    const server = await open({
      vote: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await click(inputs()[1]);
    await click(submitButton());
    await wait(20);
    assert.equal(server.votes.length, 1);
    assert.match(text(), /nevíme, jestli odpověď dorazila/);
    assert.doesNotMatch(text(), /započítaný/);
    assert.equal(inputs()[1].checked, true);
    assert.equal(submitButton()!.disabled, false);
  });
});

test("odeslání bez odpovědi serveru skončí po časovém limitu", async () => {
  serve({ vote: (_, signal) => new Promise<Response>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))) });
  assert.deepEqual(await sendVote("123456", { questionId: 1, answer: { optionId: 1 }, participantId: "p" }, 30), { kind: "unknown" });
});
