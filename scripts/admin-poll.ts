// Správa závadných anket provozovatelem — jen s přístupem k DB:
//
//   DATABASE_URL=… npm run admin:poll -- info   123456
//   DATABASE_URL=… npm run admin:poll -- block  123456
//   DATABASE_URL=… npm run admin:poll -- delete 123456 --yes
//
// `block` je okamžitý a vždy bezpečný (anketa i odkaz na správu hned
// vrací 404). `delete` maže data trvale, proto chce --yes.
import { blockPoll, deletePoll, getAdminPollInfo } from "../lib/polls/admin.ts";

async function main() {
  const [command, code, flag] = process.argv.slice(2);
  if (!command || !code || !["info", "block", "delete"].includes(command)) {
    console.error("Použití: npm run admin:poll -- <info|block|delete> <šestimístný kód> [--yes]");
    process.exit(2);
  }

  const before = await getAdminPollInfo(code);
  if (!before) {
    console.error(`Hlasování ${code} neexistuje.`);
    process.exit(1);
  }
  console.log(JSON.stringify(before, null, 2));
  if (command === "info") return;

  if (command === "block") {
    await blockPoll(code);
    console.log(`Zablokováno: ${code} (uzavřeno, platnost ukončena).`);
    return;
  }

  if (flag !== "--yes") {
    console.error("Trvalé smazání potvrďte parametrem --yes (nebo použijte block).");
    process.exit(2);
  }
  const result = await deletePoll(code);
  if (!result.ok) {
    console.error(
      result.reason === "has_images"
        ? "Hlasování má obrázky v Content API. Nejdřív `block`, obrázky smaže denní úklid po 7 dnech, pak `delete`."
        : `Hlasování ${code} neexistuje.`
    );
    process.exit(1);
  }
  console.log(`Smazáno: ${code}.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Chyba:", error);
    process.exit(1);
  });
