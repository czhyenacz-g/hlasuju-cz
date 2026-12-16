import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../db/schema.ts";
import { setDbForTesting } from "../db/index.ts";
import { MIGRATIONS_FOLDER } from "./helpers/db.ts";
import { getPublicPoll } from "../lib/polls/get-public-poll.ts";
import { getModeratorPoll } from "../lib/polls/get-moderator-poll.ts";
import { getEditorContent } from "../lib/polls/get-editor-content.ts";

async function runSqlFile(client: PGlite, file: string) {
  const sql = readFileSync(join(MIGRATIONS_FOLDER, file), "utf8");
  for (const statement of sql.split("--> statement-breakpoint")) {
    if (statement.trim()) await client.exec(statement);
  }
}

describe("migrace od 0001 dál jsou zpětně kompatibilní", () => {
  test("hlasování založené před migrací (bez obrázků/odkazů) dál funguje", async () => {
    const client = new PGlite();
    const files = readdirSync(MIGRATIONS_FOLDER).filter((file) => file.endsWith(".sql")).sort();
    assert.equal(files[0], "0000_tidy_sunfire.sql");

    await runSqlFile(client, files[0]);
    // Data ve tvaru, jak je zapisovala původní verze aplikace.
    await client.exec(`
      INSERT INTO polls (id, title, public_code, moderator_token, status, active_question_id, expires_at)
        VALUES (1, 'Staré', '424242', 'legacy-token-legacy-token-legacy-token-abc', 'active', 10, now() + interval '10 days');
      INSERT INTO questions (id, poll_id, text, position, status) VALUES (10, 1, 'Stará otázka', 0, 'active'), (11, 1, 'Další', 1, 'prepared');
      INSERT INTO options (id, question_id, text, position) VALUES (100, 10, 'A', 0), (101, 10, 'B', 1), (102, 11, 'C', 0), (103, 11, 'D', 1);
      INSERT INTO votes (question_id, option_id, participant_id) VALUES (10, 100, 'p1');
    `);

    for (const file of files.slice(1)) await runSqlFile(client, file);

    setDbForTesting(drizzle(client, { schema }) as never);
    try {
      const view = await getPublicPoll("424242");
      assert.equal(view?.activeQuestion?.text, "Stará otázka");
      assert.deepEqual(view?.activeQuestion?.images, []);
      assert.equal(view?.activeQuestion?.link, null);

      const moderator = await getModeratorPoll("legacy-token-legacy-token-legacy-token-abc");
      assert.equal(moderator?.questions[0].totalVotes, 1);

      const editor = await getEditorContent("legacy-token-legacy-token-legacy-token-abc");
      assert.equal(editor?.version, 1);
      assert.equal(editor?.questions[0].locked, true);
      assert.equal(editor?.questions[1].locked, false);

      // 0003/0004: historická data bez správné odpovědi a bez odeslaných výsledků.
      assert.equal(editor?.questions[0].correctOptionId, null);
      assert.equal(moderator?.questions[0].correctOptionId, null);
      assert.equal(moderator?.resultsEmail.remaining, 3);
      // 0005: historická hlasování zůstávají anonymní.
      assert.equal(view?.requireParticipantName, false);
      assert.equal(moderator?.requireParticipantName, false);
      // 0006: historická hlasování zůstávají živá (moderovaná).
      assert.equal(view?.mode, "live");
      assert.equal(moderator?.mode, "live");
      // 0007: historické otázky jsou slajdy typu „otázka“ za 1 bod, bez vazeb.
      assert.equal(moderator?.questions[0].kind, "question");
      assert.equal(moderator?.questions[0].points, 1);
      assert.equal(moderator?.questions[0].body, null);
      assert.equal(moderator?.questions[0].resultsQuestionId, null);
      assert.equal(moderator?.questions[0].leaderboard, null);
      assert.equal(view?.slide, null);
      // 0016: historické otázky jsou „jedna možnost“ a jejich hlasy se dál počítají.
      assert.equal(view?.activeQuestion?.questionType, "single");
      assert.equal(moderator?.questions[0].questionType, "single");
      assert.equal(moderator?.questions[0].settings, null);
      assert.deepEqual(moderator?.questions[0].options.map((option) => option.votes), [1, 0]);

      // Zápisy ve tvaru staré verze aplikace (bez nových sloupců) dál projdou.
      await client.exec(`
        INSERT INTO polls (id, title, public_code, moderator_token, status, expires_at)
          VALUES (2, 'Starý kód', '525252', 'legacy-token-legacy-token-legacy-token-def', 'active', now() + interval '10 days');
        INSERT INTO questions (id, poll_id, text, position, status) VALUES (20, 2, 'Q', 0, 'prepared');
        INSERT INTO options (id, question_id, text, position) VALUES (200, 20, 'A', 0), (201, 20, 'B', 1);
        INSERT INTO votes (question_id, option_id, participant_id) VALUES (20, 201, 'stary');
      `);
      const legacy = await getEditorContent("legacy-token-legacy-token-legacy-token-def");
      assert.equal(legacy?.questions[0].correctOptionId, null);
    } finally {
      setDbForTesting(null);
      await client.close();
    }
  });
});
