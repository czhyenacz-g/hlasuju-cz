import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { routeParams, setupTestDb, jsonRequest } from "./helpers/db.ts";
import { createPoll, SAMPLE_QUESTIONS } from "./helpers/polls.ts";
import * as duplicateRoute from "../app/api/polls/moderator/[moderatorToken]/duplicate/route.ts";
import { polls, supportRequests } from "../db/schema.ts";
import { buildPollCreatedEmail, sendPollCreatedEmail, SUPPORT_QR_CID } from "../lib/email/send-poll-created-email.ts";
import { buildSupportSpd, czechAccountToIban, isValidIban, supportQrPng } from "../lib/email/payment-qr.ts";
import { claimSupportRequest, normalizeEmail, STALE_CLAIM_MS } from "../lib/polls/support-request.ts";

// Resend SDK volá globální fetch — zachytí se tady, nic neodchází ven.
type SentEmail = {
  to: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: { type: string; data: number[] }; content_type?: string; inline_content_id?: string }[];
};
const sent: SentEmail[] = [];
let resendMode: "ok" | "error" = "ok";
const realFetch = globalThis.fetch;
let testDb: Awaited<ReturnType<typeof setupTestDb>>;
const savedKey = process.env.RESEND_API_KEY;

before(async () => {
  testDb = await setupTestDb();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("https://api.resend.com/")) return realFetch(input, init);
    if (resendMode === "error") {
      return new Response(JSON.stringify({ name: "validation_error", message: "x", statusCode: 403 }), { status: 403, headers: { "content-type": "application/json" } });
    }
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ id: `email-${sent.length}` }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  if (savedKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = savedKey;
  await testDb.close();
});
beforeEach(() => {
  sent.length = 0;
  resendMode = "ok";
  process.env.RESEND_API_KEY = "re_test_key";
});

const SUPPORT_HEADING = "Jste s Hlasuju spokojeni?";

/** E-mail jde přes after() na pozadí — počkat na odeslání a na zápis evidence po něm. */
async function waitForSent(count: number) {
  for (let i = 0; i < 100 && sent.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 30));
}

async function createWithEmail(email: string) {
  const before = sent.length;
  const { response, body } = await createPoll({ title: "Školení", email, questions: SAMPLE_QUESTIONS });
  assert.equal(response.status, 201);
  await waitForSent(before + 1);
  assert.equal(sent.length, before + 1, "přístupový e-mail musí odejít vždy");
  return { body, email: sent[sent.length - 1] };
}

function countSupport(email: SentEmail) {
  return {
    html: email.html.split(SUPPORT_HEADING).length - 1,
    text: email.text.split(SUPPORT_HEADING).length - 1,
    inline: (email.attachments ?? []).filter((a) => a.inline_content_id === SUPPORT_QR_CID).length,
  };
}

async function supportRow(email: string) {
  const [row] = await testDb.db.select().from(supportRequests).where(eq(supportRequests.email, normalizeEmail(email)));
  return row;
}

describe("QR Platba", () => {
  test("IBAN z čísla účtu je správný a platný", () => {
    assert.equal(czechAccountToIban("8216903002/5500"), "CZ1655000000008216903002");
    assert.ok(isValidIban("CZ1655000000008216903002"));
    assert.equal(isValidIban("CZ1755000000008216903002"), false);
    // Známý veřejný příklad s předčíslím (ČBA): 19-2000145399/0800.
    assert.equal(czechAccountToIban("19-2000145399/0800"), "CZ6508000000192000145399");
  });

  test("SPD řetězec: účet, částka, měna, zpráva", () => {
    assert.equal(buildSupportSpd(), "SPD*1.0*ACC:CZ1655000000008216903002*AM:200.00*CC:CZK*MSG:Podpora Hlasuju.cz");
  });

  test("PNG je skutečný obrázek dostatečné velikosti", async () => {
    const png = await supportQrPng();
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const width = png.readUInt32BE(16);
    assert.equal(width, png.readUInt32BE(20));
    assert.ok(width >= 300, `šířka ${width}px`);
  });
});

describe("jednorázová žádost o příspěvek v přístupovém e-mailu", () => {
  test("první prezentace bez žádosti, druhá s žádostí právě jednou, další už ne", async () => {
    const address = "Poradatel@Example.test";
    const first = await createWithEmail(address);
    assert.deepEqual(countSupport(first.email), { html: 0, text: 0, inline: 0 });
    assert.equal(first.email.attachments, undefined);
    assert.equal(await supportRow(address), undefined);

    // Jiná velikost písmen a mezery = tentýž pořadatel.
    const second = await createWithEmail("  poradatel@example.TEST ");
    assert.deepEqual(countSupport(second.email), { html: 1, text: 1, inline: 1 });
    const html = second.email.html;
    assert.match(html, new RegExp(`src="cid:${SUPPORT_QR_CID}"`));
    // Přístupové údaje zůstávají nahoře, žádost až pod nimi.
    assert.ok(html.indexOf(`/m/${second.body.moderatorToken}`) < html.indexOf(SUPPORT_HEADING));
    assert.ok(second.email.text.indexOf(`/m/${second.body.moderatorToken}`) < second.email.text.indexOf(SUPPORT_HEADING));
    for (const content of [html, second.email.text]) {
      assert.match(content, /dobrovolným příspěvkem 200 Kč/);
      assert.match(content, /8216903002\/5500/);
      assert.match(content, /Částka: (<strong>)?200 Kč/);
      assert.match(content, /Hlasuju zůstává zdarma\. Děkujeme za podporu!/);
    }
    const attachment = second.email.attachments![0];
    assert.equal(attachment.content_type, "image/png");
    assert.deepEqual(Buffer.from(attachment.content.data), await supportQrPng());
    assert.ok((await supportRow(address))?.sentAt, "žádost je evidovaná jako odeslaná");

    const third = await createWithEmail("poradatel@example.test");
    assert.deepEqual(countSupport(third.email), { html: 0, text: 0, inline: 0 });
  });

  test("opětovné zaslání přístupu ke stejné prezentaci žádost nespouští", async () => {
    const address = "znovu@example.test";
    await createWithEmail(address);
    const { body } = await createWithEmail("other@example.test");
    // Znovu přístup k první prezentaci téhož pořadatele (newPoll nenastaveno).
    const [poll] = await testDb.db.select().from(polls).where(eq(polls.email, address));
    await sendPollCreatedEmail({ to: address, title: poll.title, publicCode: poll.publicCode, moderatorToken: poll.moderatorToken });
    assert.equal(countSupport(sent[sent.length - 1]).html, 0);
    // Ani když by šlo o „novou“ prezentaci, ale je to jediná prezentace adresy.
    await sendPollCreatedEmail({ to: address, title: null, publicCode: poll.publicCode, moderatorToken: poll.moderatorToken, newPoll: true });
    assert.equal(countSupport(sent[sent.length - 1]).html, 0);
    assert.ok(body.publicCode);
    assert.equal(await supportRow(address), undefined);
  });

  test("historické prezentace (před nasazením) se počítají", async () => {
    await testDb.db.insert(polls).values({
      publicCode: "990001",
      moderatorToken: "historicky-token-0001-xxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      email: "Historik@Example.test",
      status: "closed",
      createdAt: new Date("2025-03-01T10:00:00Z"),
      expiresAt: new Date("2025-04-01T10:00:00Z"),
    });
    const { email } = await createWithEmail("historik@example.test");
    assert.equal(countSupport(email).html, 1);
  });

  test("nový běh prezentace (duplikát) je další prezentace", async () => {
    const { body } = await createWithEmail("beh@example.test");
    const response = await duplicateRoute.POST(jsonRequest("/x", "POST") as never, routeParams({ moderatorToken: body.moderatorToken }));
    assert.equal(response.status, 201);
    await waitForSent(sent.length + 1);
    assert.equal(countSupport(sent[sent.length - 1]).html, 1);
  });

  test("chyba odeslání žádost neoznačí; zkusí se u další prezentace", async () => {
    const address = "chyba@example.test";
    await createWithEmail(address);
    resendMode = "error";
    const originalError = console.error;
    console.error = () => {};
    try {
      await createPoll({ title: "x", email: address, questions: SAMPLE_QUESTIONS });
      await new Promise((resolve) => setTimeout(resolve, 150));
    } finally {
      console.error = originalError;
    }
    assert.equal(await supportRow(address), undefined, "neúspěšná žádost se neeviduje");
    resendMode = "ok";
    const { email } = await createWithEmail(address);
    assert.equal(countSupport(email).html, 1);
    assert.ok((await supportRow(address))?.sentAt);
  });

  test("souběžné prezentace: žádost si rezervuje jen jedna; propadlou rezervaci jde převzít", async () => {
    const address = "soubeh@example.test";
    await createWithEmail(address);
    const results = await Promise.all([claimSupportRequest(address, "000000"), claimSupportRequest(address, "000000"), claimSupportRequest(address, "000000")]);
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(await claimSupportRequest(address, "000000"), false, "čerstvá rezervace blokuje");

    await testDb.db
      .update(supportRequests)
      .set({ claimedAt: new Date(Date.now() - STALE_CLAIM_MS - 1000) })
      .where(eq(supportRequests.email, address));
    assert.equal(await claimSupportRequest(address, "000000"), true, "propadlá neodeslaná rezervace jde převzít");

    await testDb.db.update(supportRequests).set({ sentAt: new Date(), claimedAt: new Date(0) }).where(eq(supportRequests.email, address));
    assert.equal(await claimSupportRequest(address, "000000"), false, "odeslanou žádost nic nepřevezme");
  });

  test("bez žádosti je e-mail stejný jako dřív", () => {
    const params = { title: "T", publicCode: "123456", moderatorToken: "tok" };
    const plain = buildPollCreatedEmail(params);
    assert.deepEqual(buildPollCreatedEmail({ ...params, supportRequest: false }), plain);
    assert.equal(plain.html.includes("cid:"), false);
  });
});
