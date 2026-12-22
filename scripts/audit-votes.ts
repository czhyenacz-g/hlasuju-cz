// Kontrola uložených hlasů a výpočtu bodů (docs/audit-hlasovani.md):
//
//   DATABASE_URL=… npm run audit:votes
//
// Vždy jen „dry-run“: běží v transakci READ ONLY, nic neopravuje ani
// nepřepočítává a vypisuje jen počty a ID otázek, nic o účastnících.
// Návratový kód 1 = našel se problém.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Db } from "../db/index.ts";
import * as schema from "../db/schema.ts";
import { auditVotes } from "../lib/ops/audit-votes.ts";

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Chybí DATABASE_URL.");
  const client = postgres(url, { max: 1, prepare: false });
  try {
    const db = drizzle(client, { schema });
    const audit = await db.transaction((tx) => auditVotes(tx as unknown as Db), { accessMode: "read only", isolationLevel: "repeatable read" });
    console.log(JSON.stringify(audit, null, 2));
    return Object.keys(audit.problems).length === 0 ? 0 : 1;
  } finally {
    await client.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error("Chyba:", error instanceof Error ? error.message : error);
    process.exit(2);
  });
