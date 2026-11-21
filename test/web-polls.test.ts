// Ankety na web (/ankety): datum ukončení, limit odpovědí, kód pro
// vložení, automatická výška, CSRF, správa provozovatelem a „Vaše ankety“.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { jsonRequest, routeParams, setupTestDb, uniqueIp } from "./helpers/db.ts";
import { contentToPayload, createPoll, endPoll, getContent, getFinal, getModerator, getPublic, putContent, vote } from "./helpers/polls.ts";
import * as createRoute from "../app/api/polls/route.ts";
import * as voteRoute from "../app/api/polls/public/[publicCode]/vote/route.ts";
import { pollImages, polls } from "../db/schema.ts";
import { addDays, endOfDayInPrague, formatClosingDay, parseClosingDate, todayInPrague } from "../lib/polls/closing-date.ts";
import { EMBED_MAX_HEIGHT, EMBED_MIN_HEIGHT, embedCode, embedIframe, readHeightMessage } from "../lib/polls/embed.ts";
import { blockPoll, deletePoll, getAdminPollInfo } from "../lib/polls/admin.ts";
import { forgetMyPoll, MY_POLLS_KEY, readMyPolls, rememberMyPoll } from "../lib/polls/my-polls.ts";
import nextConfig from "../next.config.ts";

let testDb: Awaited<ReturnType<typeof setupTestDb>>;
before(async () => {
  testDb = await setupTestDb();
});
after(async () => {
  await testDb.close();
});

const QUESTION = { text: "Jakou kávu pijete?", options: [{ text: "Espresso" }, { text: "Cappuccino" }, { text: "Žádnou" }] };

async function createWebPoll(extra: Record<string, unknown> = {}, question: Record<string, unknown> = QUESTION) {
  const { response, body } = await createPoll({ mode: "self_service", questions: [question], ...extra });
  assert.equal(response.status, 201, JSON.stringify(body));
  const { body: mod } = await getModerator(body.moderatorToken);
  return {
    token: body.moderatorToken as string,
    code: body.publicCode as string,
    questionId: body.questionIds[0] as number,
    optionIds: mod.questions[0].options.map((o: { id: number }) => o.id) as number[],
  };
}

describe("datum ukončení — výpočet", () => {
  test("konec dne v českém čase (zima i léto)", () => {
    assert.equal(endOfDayInPrague("2026-01-15").toISOString(), "2026-01-15T23:00:00.000Z");
    assert.equal(endOfDayInPrague("2026-07-15").toISOString(), "2026-07-15T22:00:00.000Z");
    // Den přechodu na letní čas (29. 3. 2026) a zpět (25. 10. 2026).
    assert.equal(endOfDayInPrague("2026-03-29").toISOString(), "2026-03-29T22:00:00.000Z");
    assert.equal(endOfDayInPrague("2026-10-25").toISOString(), "2026-10-25T23:00:00.000Z");
    assert.equal(endOfDayInPrague("2026-12-31").toISOString(), "2026-12-31T23:00:00.000Z");
  });

  test("validace: prázdné, minulost, dnešek, rok dopředu, nesmysl", () => {
    const now = new Date("2026-11-21T10:00:00Z");
    assert.deepEqual(parseClosingDate(undefined, now), { ok: true, value: null });
    assert.deepEqual(parseClosingDate("", now), { ok: true, value: null });
    assert.equal(parseClosingDate("2026-11-20", now).ok, false, "včerejšek");
    assert.equal(parseClosingDate("2026-11-21", now).ok, true, "dnešek");
    assert.equal(parseClosingDate(addDays("2026-11-21", 365), now).ok, true);
    assert.equal(parseClosingDate(addDays("2026-11-21", 366), now).ok, false);
    assert.equal(parseClosingDate("2026-02-31", now).ok, false);
    assert.equal(parseClosingDate("21. 11. 2026", now).ok, false);
    assert.equal(parseClosingDate(20261121, now).ok, false);
    // Pozdě večer UTC už je v Praze další den.
    assert.equal(todayInPrague(new Date("2026-11-21T23:30:00Z")), "2026-11-22");
  });

  test("zobrazení posledního dne hlasování", () => {
    assert.equal(formatClosingDay(endOfDayInPrague("2026-11-30")), "30. 11. 2026");
  });
});

describe("vytvoření ankety na web", () => {
  test("2–5 odpovědí (prezentace dál až 10)", async () => {
    const options = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `Možnost ${i + 1}` }));
    const six = await createPoll({ mode: "self_service", questions: [{ text: "Q", options: options(6) }] });
    assert.equal(six.response.status, 400);
    assert.match(six.body.error, /nejvýš 5/);
    const one = await createPoll({ mode: "self_service", questions: [{ text: "Q", options: options(1) }] });
    assert.equal(one.response.status, 400);
    await createWebPoll({}, { text: "Q", options: options(5) });
    const liveTen = await createPoll({ questions: [{ text: "Q", options: options(10) }] });
    assert.equal(liveTen.response.status, 201, "prezentační režim beze změny");
  });

  test("datum ukončení: uloží se, platnost vydrží do něj + 30 dní", async () => {
    const closesOn = addDays(todayInPrague(), 60);
    const poll = await createWebPoll({ closesOn });
    const [row] = await testDb.db.select().from(polls).where(eq(polls.publicCode, poll.code));
    assert.equal(row.closesAt?.toISOString(), endOfDayInPrague(closesOn).toISOString());
    assert.ok(row.expiresAt.getTime() >= endOfDayInPrague(closesOn).getTime() + 29 * 24 * 3600_000);
    const { body: pub } = await getPublic(poll.code);
    assert.equal(pub.closesAt, row.closesAt?.toISOString());
    const { body: mod } = await getModerator(poll.token);
    assert.equal(mod.closesAt, row.closesAt?.toISOString());
  });

  test("datum ukončení: odmítne minulost, neplatný tvar i živé hlasování", async () => {
    const past = await createPoll({ mode: "self_service", closesOn: addDays(todayInPrague(), -1), questions: [QUESTION] });
    assert.equal(past.response.status, 400);
    const bad = await createPoll({ mode: "self_service", closesOn: "zítra", questions: [QUESTION] });
    assert.equal(bad.response.status, 400);
    const live = await createPoll({ closesOn: addDays(todayInPrague(), 3), questions: [QUESTION] });
    assert.equal(live.response.status, 400);
  });

  test("úprava před prvním hlasem: nejvýš 5 odpovědí", async () => {
    const poll = await createWebPoll();
    const { body: content } = await getContent(poll.token);
    const payload = contentToPayload(content);
    payload.questions[0].options = [...payload.questions[0].options, ...[4, 5, 6].map((i) => ({ text: `Nová ${i}` }))] as never;
    const six = await putContent(poll.token, payload);
    assert.equal(six.response.status, 409, JSON.stringify(six.body));
    assert.match(six.body.error, /nejvýš 5 odpovědí/);
    payload.questions[0].options = payload.questions[0].options.slice(0, 5);
    const five = await putContent(poll.token, payload);
    assert.equal(five.response.status, 200, JSON.stringify(five.body));
  });
});

describe("uzavření po datu ukončení", () => {
  async function expireDeadline(code: string) {
    await testDb.db.update(polls).set({ closesAt: sql`now() - interval '1 minute'` }).where(eq(polls.publicCode, code));
  }

  test("po termínu hlas neprojde a anketa se uzavře se stejnými výsledky", async () => {
    const poll = await createWebPoll({ closesOn: todayInPrague() });
    assert.equal((await vote(poll.code, poll.questionId, poll.optionIds[0], "early-1")).response.status, 200);
    assert.equal((await vote(poll.code, poll.questionId, poll.optionIds[1], "early-2")).response.status, 200);

    await expireDeadline(poll.code);
    const late = await vote(poll.code, poll.questionId, poll.optionIds[0], "late-1");
    assert.equal(late.response.status, 409);

    const [row] = await testDb.db.select({ status: polls.status }).from(polls).where(eq(polls.publicCode, poll.code));
    assert.equal(row.status, "closed", "uzavřeno v DB, ne jen na oko");

    // Výsledky po uzavření vidí i ten, kdo nehlasoval.
    const final = await getFinal(poll.code, "nehlasoval");
    assert.equal(final.response.status, 200);
    assert.equal(final.body.pollStatus, "closed");
    assert.equal(final.body.questions[0].totalVotes, 2);
    assert.deepEqual(
      final.body.questions[0].options.map((o: { votes: number }) => o.votes),
      [1, 1, 0]
    );
  });

  test("uzavře se i jen čtením (veřejná stránka, správa)", async () => {
    const poll = await createWebPoll({ closesOn: todayInPrague() });
    await expireDeadline(poll.code);
    const { body: pub } = await getPublic(poll.code);
    assert.equal(pub.pollStatus, "closed");
    assert.equal(pub.activeQuestion, null);
    const { body: mod } = await getModerator(poll.token);
    assert.equal(mod.pollStatus, "closed");
  });

  test("před termínem se hlasuje normálně, ruční ukončení dál funguje", async () => {
    const poll = await createWebPoll({ closesOn: addDays(todayInPrague(), 5) });
    assert.equal((await vote(poll.code, poll.questionId, poll.optionIds[2], "v1")).response.status, 200);
    const { body: pub } = await getPublic(poll.code);
    assert.equal(pub.pollStatus, "active");
    assert.equal((await endPoll(poll.token)).status, 200);
    assert.equal((await vote(poll.code, poll.questionId, poll.optionIds[2], "v2")).response.status, 409);
  });
});

describe("hlasování a výsledky", () => {
  test("výsledky jen ze skutečných hlasů, opakovaný hlas se nezapočte", async () => {
    const poll = await createWebPoll();
    assert.equal((await getFinal(poll.code, "a")).response.status, 403, "výsledky až po vlastním hlasu");
    await vote(poll.code, poll.questionId, poll.optionIds[0], "a");
    await vote(poll.code, poll.questionId, poll.optionIds[1], "a"); // stejný prohlížeč znovu
    await vote(poll.code, poll.questionId, poll.optionIds[1], "b");
    await vote(poll.code, poll.questionId, poll.optionIds[1], "c");
    const final = await getFinal(poll.code, "a");
    assert.equal(final.response.status, 200);
    assert.equal(final.body.questions[0].totalVotes, 3);
    assert.deepEqual(
      final.body.questions[0].options.map((o: { votes: number }) => o.votes),
      [1, 2, 0]
    );
    assert.equal(final.body.questions[0].participantSelectedOptionId, poll.optionIds[0], "platí první hlas");
    assert.equal(final.body.questions[0].correctOptionId, null);
  });
});

describe("CSRF: jen JSON požadavky", () => {
  test("hlas poslaný jako formulář / text/plain z cizí stránky se odmítne", async () => {
    const poll = await createWebPoll();
    const body = JSON.stringify({ questionId: poll.questionId, optionId: poll.optionIds[0], participantId: "csrf" });
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      const request = new Request("http://localhost/x", { method: "POST", headers: { "content-type": type, "x-forwarded-for": uniqueIp() }, body });
      const response = await voteRoute.POST(request, routeParams({ publicCode: poll.code }));
      assert.equal(response.status, 415, type);
    }
    const ok = await voteRoute.POST(jsonRequest("/x", "POST", JSON.parse(body)), routeParams({ publicCode: poll.code }));
    assert.equal(ok.status, 200);
    const final = await getFinal(poll.code, "csrf");
    assert.equal(final.body.questions[0].totalVotes, 1);
  });

  test("vytvoření ankety jen jako JSON", async () => {
    const request = new Request("http://localhost/api/polls", {
      method: "POST",
      headers: { "content-type": "text/plain", "x-forwarded-for": uniqueIp() },
      body: JSON.stringify({ mode: "self_service", questions: [QUESTION] }),
    });
    const response = await createRoute.POST(request as never);
    assert.equal(response.status, 415);
  });
});

describe("kód pro vložení a automatická výška", () => {
  test("kód obsahuje jen veřejný kód a skript s kontrolou původu", () => {
    const code = embedCode("https://hlasuju.cz", "123456");
    assert.match(code, /<iframe id="hlasuju-123456" src="https:\/\/hlasuju\.cz\/embed\/123456"/);
    assert.match(code, /loading="lazy"/);
    assert.match(code, /e\.origin!=="https:\/\/hlasuju\.cz"/);
    assert.match(code, /e\.source!==f\.contentWindow/);
    assert.ok(!embedIframe("https://hlasuju.cz", "123456").includes("<script"));
    assert.throws(() => embedCode("https://hlasuju.cz", '1"><script>'));
    assert.throws(() => embedCode("javascript:alert(1)", "123456"));
  });

  test("zpráva o výšce: jen správný typ a kód, výška omezená", () => {
    assert.equal(readHeightMessage({ type: "hlasuju:height", code: "123456", height: 512.4 }, "123456"), 512);
    assert.equal(readHeightMessage({ type: "hlasuju:height", code: "123456", height: 5 }, "123456"), EMBED_MIN_HEIGHT);
    assert.equal(readHeightMessage({ type: "hlasuju:height", code: "123456", height: 99999 }, "123456"), EMBED_MAX_HEIGHT);
    assert.equal(readHeightMessage({ type: "hlasuju:height", code: "654321", height: 300 }, "123456"), null);
    assert.equal(readHeightMessage({ type: "jiny", code: "123456", height: 300 }, "123456"), null);
    assert.equal(readHeightMessage("hlasuju:height", "123456"), null);
    assert.equal(readHeightMessage({ type: "hlasuju:height", code: "123456", height: "x" }, "123456"), null);
  });

  test("hlavičky: do iframe smí jen /embed, staré /pro-weby přesměrované", async () => {
    const headers = await nextConfig.headers!();
    const embed = headers.find((h) => h.source === "/embed/:path*");
    const rest = headers.find((h) => h.source === "/((?!embed/).*)");
    assert.match(embed!.headers.find((h) => h.key === "Content-Security-Policy")!.value, /frame-ancestors \*/);
    assert.ok(!embed!.headers.some((h) => h.key === "X-Frame-Options"));
    assert.equal(rest!.headers.find((h) => h.key === "X-Frame-Options")!.value, "DENY");
    assert.equal(rest!.headers.find((h) => h.key === "Content-Security-Policy")!.value, "frame-ancestors 'none'");
    // Vzor chrání i moderátorskou konzoli a /ankety.
    const pattern = new RegExp(`^${rest!.source.replace("/(", "/(?:")}$`);
    for (const path of ["/m/abc", "/ankety", "/123456", "/"]) assert.ok(pattern.test(path), path);
    assert.ok(!pattern.test("/embed/123456"));

    const redirects = await nextConfig.redirects!();
    assert.deepEqual(
      redirects.map((r) => [r.source, r.destination, r.permanent]),
      [
        ["/pro-weby", "/ankety", true],
        ["/pro-weby/vytvorit", "/ankety/vytvorit", true],
      ]
    );
  });
});

describe("správa provozovatelem (scripts/admin-poll.ts)", () => {
  test("block: anketa, widget i odkaz na správu hned zmizí, nejde obnovit", async () => {
    const poll = await createWebPoll();
    await vote(poll.code, poll.questionId, poll.optionIds[0], "x");
    const info = await getAdminPollInfo(poll.code);
    assert.equal(info?.votes, 1);
    assert.equal(info?.question, QUESTION.text);
    assert.equal(await blockPoll(poll.code), true);
    assert.equal((await getPublic(poll.code)).response.status, 404);
    assert.equal((await getModerator(poll.token)).response.status, 404);
    assert.equal((await vote(poll.code, poll.questionId, poll.optionIds[0], "y")).response.status, 404);
    assert.equal((await endPoll(poll.token)).status, 404, "ukončení neprodlouží platnost");
    assert.equal((await getAdminPollInfo(poll.code))?.expired, true);
    assert.equal(await blockPoll("000000"), false);
  });

  test("delete: smaže data, s obrázky v úložišti odmítne", async () => {
    const poll = await createWebPoll();
    const [row] = await testDb.db.select({ id: polls.id }).from(polls).where(eq(polls.publicCode, poll.code));
    await testDb.db.insert(pollImages).values({ pollId: row.id, storageId: "s1", url: "https://example.test/a.jpg", width: 10, height: 10 });
    assert.deepEqual(await deletePoll(poll.code), { ok: false, reason: "has_images" });
    await testDb.db.update(pollImages).set({ deletedAt: new Date() }).where(eq(pollImages.pollId, row.id));
    assert.deepEqual(await deletePoll(poll.code), { ok: true });
    assert.equal(await getAdminPollInfo(poll.code), null);
    assert.deepEqual(await deletePoll(poll.code), { ok: false, reason: "not_found" });
  });
});

describe("Vaše ankety (localStorage)", () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
  }
  const TOKEN_A = "a".repeat(43);
  const TOKEN_B = "b".repeat(43);

  test("zapamatuje, aktualizuje bez duplicit, zapomene", () => {
    const storage = fakeStorage();
    rememberMyPoll(storage, { publicCode: "111111", moderatorToken: TOKEN_A, question: "První", createdAt: "2026-11-01T00:00:00.000Z" });
    rememberMyPoll(storage, { publicCode: "222222", moderatorToken: TOKEN_B, question: "Druhá", createdAt: "2026-11-02T00:00:00.000Z" });
    rememberMyPoll(storage, { publicCode: "111111", moderatorToken: TOKEN_A, question: "První upravená", createdAt: "2026-11-21T00:00:00.000Z" });
    const list = readMyPolls(storage);
    assert.deepEqual(
      list.map((p) => [p.publicCode, p.question, p.createdAt]),
      [
        ["111111", "První upravená", "2026-11-01T00:00:00.000Z"],
        ["222222", "Druhá", "2026-11-02T00:00:00.000Z"],
      ]
    );
    forgetMyPoll(storage, TOKEN_A);
    assert.deepEqual(readMyPolls(storage).map((p) => p.publicCode), ["222222"]);
  });

  test("poškozená nebo podvržená data se ignorují", () => {
    const storage = fakeStorage();
    storage.setItem(MY_POLLS_KEY, "{nevalidní");
    assert.deepEqual(readMyPolls(storage), []);
    storage.setItem(
      MY_POLLS_KEY,
      JSON.stringify([
        { publicCode: "javascript:alert(1)", moderatorToken: TOKEN_A, question: "x", createdAt: "x" },
        { publicCode: "333333", moderatorToken: "../../api", question: "x", createdAt: "x" },
        { publicCode: "444444", moderatorToken: TOKEN_B, question: "ok", createdAt: "2026-11-21T00:00:00.000Z" },
      ])
    );
    assert.deepEqual(readMyPolls(storage).map((p) => p.publicCode), ["444444"]);
    assert.deepEqual(readMyPolls(null), []);
  });
});
