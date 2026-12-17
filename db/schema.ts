import { boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import type { CorrectAnswer, PinPoint, QuestionSettings } from "../lib/polls/types.ts";

// Nejjednodušší schéma, které pokrývá zadání: poll -> otázky -> možnosti,
// hlasy zvlášť (1:N na otázku, ne sloupec navíc na option) — viz zadání.
// Žádné participant/user tabulky (žádná registrace, viz zadání) —
// `participant_id` je jen náhodný string generovaný v prohlížeči
// (localStorage), ne cizí klíč na nic.

export const polls = pgTable(
  "polls",
  {
    id: serial("id").primaryKey(),
    title: varchar("title", { length: 200 }),
    // 6místný číselný kód (viz lib/polls/tokens.ts) — krátký, dobře
    // opisovatelný, NENÍ to autentizace (viz zadání "nepoužívej krátký
    // veřejný kód jako autentizaci moderátora").
    publicCode: varchar("public_code", { length: 12 }).notNull(),
    // Dlouhý kryptograficky náhodný token — jediná autentizace
    // moderátora (capability URL vzor). Nikdy se nevrací v žádné
    // veřejné/účastnické odpovědi API.
    moderatorToken: varchar("moderator_token", { length: 64 }).notNull(),
    email: varchar("email", { length: 320 }),
    // "active" | "closed" — viz lib/polls/types.ts pro přesné hodnoty.
    status: varchar("status", { length: 16 }).notNull().default("active"),
    // Záměrně BEZ .references() na questions.id — kruhová závislost mezi
    // tabulkama (questions.poll_id -> polls.id) by šla vyřešit, ale pro
    // tenhle jednoduchý model to není potřeba (viz zadání "pokud lze
    // model zjednodušit, udělej to"); referenční integritu tady hlídá
    // jen aplikační kód (activate-question.ts).
    activeQuestionId: integer("active_question_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Expirace se jen respektuje při čtení (WHERE expires_at > now()),
    // žádný cron/fyzické mazání pro MVP, viz zadání.
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Optimistický zámek pro editaci obsahu (lib/polls/update-poll-content.ts)
    // — každé uložení ho zvýší, uložení se starší verzí se odmítne, takže
    // dvě otevřená okna editoru si tiše nepřepíšou změny.
    version: integer("version").notNull().default(1),
    // E-mail s výsledky (lib/polls/send-results-email.ts): kdy naposledy a
    // kolikrát — brání opakovanému odesílání na adresu moderátora.
    resultsEmailSentAt: timestamp("results_email_sent_at", { withTimezone: true }),
    resultsEmailCount: integer("results_email_count").notNull().default(0),
    // Jmenovitý režim: účastník musí před hlasováním zadat jméno/přezdívku
    // (tabulka participants). Nastavuje se jen při vytvoření, pak se nemění.
    requireParticipantName: boolean("require_participant_name").notNull().default(false),
    // "live" = živé hlasování s moderátorem (výchozí, všechna historická),
    // "self_service" = veřejná anketa pro web: jedna otázka, hlasuje se
    // hned od vytvoření bez moderátora. Nastavuje se jen při vytvoření.
    mode: varchar("mode", { length: 20 }).notNull().default("live"),
    // Jen veřejná anketa: nepovinný konec hlasování (konec zvoleného dne
    // v Europe/Prague). Po něm se anketa při nejbližším čtení uzavře
    // stejně jako ručním „Ukončit“ (lib/polls/end-poll.ts closeIfDue).
    closesAt: timestamp("closes_at", { withTimezone: true }),
    // Obrázek na pozadí promítání (celá prezentace, jen plátno — účastníci
    // ho nedostávají). Jen obrázek nahraný do tohoto hlasování (poll_images)
    // nebo převzatý z originálu při novém běhu (duplicate-poll.ts).
    backgroundImageUrl: varchar("background_image_url", { length: 1000 }),
    backgroundImageWidth: integer("background_image_width"),
    backgroundImageHeight: integer("background_image_height"),
  },
  (table) => [
    uniqueIndex("polls_public_code_unique").on(table.publicCode),
    uniqueIndex("polls_moderator_token_unique").on(table.moderatorToken),
  ]
);

export const questions = pgTable(
  "questions",
  {
    id: serial("id").primaryKey(),
    pollId: integer("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 300 }).notNull(),
    position: integer("position").notNull(),
    // "prepared" | "active" | "ended"
    status: varchar("status", { length: 16 }).notNull().default("prepared"),
    // Obrázek je v Universal Content API, tady jen jeho veřejná URL
    // (smí to být jen URL z poll_images tohoto hlasování, viz
    // lib/polls/update-poll-content.ts) + rozměry a alt text.
    imageUrl: varchar("image_url", { length: 1000 }),
    imageWidth: integer("image_width"),
    imageHeight: integer("image_height"),
    imageAlt: varchar("image_alt", { length: 300 }),
    // 2. a 3. obrázek slajdu (zobrazí se vedle prvního). První zůstává ve
    // sloupcích image_* (historická data beze změny), NULL = žádné další.
    // Stejná pravidla jako první obrázek: jen URL z poll_images.
    extraImages: jsonb("extra_images").$type<{ url: string; width: number; height: number; alt: string | null }[]>(),
    // Volitelný odkaz (zdroj / další informace). Jen http(s), viz
    // lib/polls/validate.ts. Účastníkům se ve výchozím stavu ukáže až po
    // ukončení otázky — odkaz může prozradit správnou odpověď.
    linkUrl: varchar("link_url", { length: 2000 }),
    linkLabel: varchar("link_label", { length: 100 }),
    linkShowDuringVoting: boolean("link_show_during_voting").notNull().default(false),
    // Nepovinná správná odpověď (options.id této otázky), NULL = běžná
    // anketa. Záměrně bez .references() (kruh questions <-> options, viz
    // polls.activeQuestionId). Účastníkům se ukazuje až po ukončení otázky.
    correctOptionId: integer("correct_option_id"),
    // Typ slajdu prezentace: "question" (výchozí, všechna historická data),
    // "content" (nadpis = text, odstavce = body, volitelný obrázek),
    // "results" (výsledky otázky results_question_id) a "leaderboard"
    // (pořadí účastníků, vlastní nadpis = text). Slajdy, které nejsou
    // otázkou, nemají odpovědi ani hlasy a zůstávají ve stavu "prepared",
    // takže je souhrny, e-mail a CSV (filtrují status != prepared) vynechají.
    kind: varchar("kind", { length: 20 }).notNull().default("question"),
    // Způsob odpovídání (jen kind = "question"): "single" (výchozí, všechna
    // historická data), "multiple", "open", "ranking", "rating", "scale",
    // "pin_on_image" — viz lib/polls/question-types/ a docs/typy-hlasovani.md.
    questionType: varchar("question_type", { length: 20 }).notNull().default("single"),
    // Nastavení podle typu (min/max výběrů, délka textu, rozsah škály, počet
    // bodů). NULL = typ nastavení nemá nebo platí výchozí (settings.ts).
    settings: jsonb("settings").$type<QuestionSettings>(),
    // Správná odpověď ostatních typů (u „jedné možnosti“ zůstává
    // correct_option_id): více možností = pořadí správných možností,
    // seřazení = pořadí v editoru, bod v obrázku = obdélník, číslo =
    // interval. NULL = bez správné odpovědi. Viz question-types/correct.ts.
    correctAnswer: jsonb("correct_answer").$type<CorrectAnswer>(),
    body: varchar("body", { length: 2000 }),
    // Záměrně bez .references() (smazání otázky nesmí smazat slajd; editor
    // chybějící vazbu označí). Jen otázka téhož hlasování.
    resultsQuestionId: integer("results_question_id"),
    // Body za správnou odpověď (jen otázka se správnou odpovědí).
    points: integer("points").notNull().default(1),
    // Bonus za rychlost: první tři správné odpovědi (podle času zápisu na
    // serveru) dostanou navíc +3/+2/+1 (lib/polls/leaderboard.ts).
    speedBonus: boolean("speed_bonus").notNull().default(false),
    // Dřívější odpočet na odpověď — už se nepoužívá (nahradilo ho
    // počítadlo uplynulého času show_timer). Sloupce time_limit_seconds
    // a answer_deadline zůstávají kvůli bezpečné migraci (žádné mazání dat).
    timeLimitSeconds: integer("time_limit_seconds"),
    // Obsahový slajd: nadpis a text na střed (výchozí vlevo).
    textCenter: boolean("text_center").notNull().default(false),
    answerDeadline: timestamp("answer_deadline", { withTimezone: true }),
    // „Zobrazovat čas“: v promítání počítadlo 00:00 od zobrazení slajdu.
    // Nic nezamyká. Výchozí: otázka zapnuto, ostatní slajdy vypnuto.
    showTimer: boolean("show_timer").notNull().default(false),
    // Počítadlo podle hodin databáze: start = slajd se zobrazil (navigace /
    // spuštění otázky), stop = otázka se uzavřela. NULL start = nepočítá se.
    timerStartedAt: timestamp("timer_started_at", { withTimezone: true }),
    timerStoppedAt: timestamp("timer_stopped_at", { withTimezone: true }),
  },
  (table) => [index("questions_poll_id_idx").on(table.pollId)]
);

export const options = pgTable(
  "options",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 150 }).notNull(),
    position: integer("position").notNull(),
  },
  (table) => [index("options_question_id_idx").on(table.questionId)]
);

// Jména/přezdívky účastníků jmenovitých hlasování — osobní údaj, vidí
// ho jen moderátor. Jeden řádek na (hlasování, participantId), ne ke
// každému hlasu. Maže se denním úklidem po vypršení hlasování
// (lib/maintenance/cleanup.ts).
export const participants = pgTable(
  "participants",
  {
    id: serial("id").primaryKey(),
    pollId: integer("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    participantId: varchar("participant_id", { length: 64 }).notNull(),
    name: varchar("name", { length: 40 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("participants_poll_participant_unique").on(table.pollId, table.participantId)]
);

export const votes = pgTable(
  "votes",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    // Jen typ "single"; u ostatních typů NULL a vyplněný je právě jeden ze
    // sloupců answer_*. Pořád jeden řádek na účastníka a otázku, takže
    // ochrana proti opakovanému hlasování (unique níž) platí pro všechny typy.
    optionId: integer("option_id").references(() => options.id, { onDelete: "cascade" }),
    // "multiple": vybrané odpovědi; "ranking": všechny odpovědi v pořadí preferencí.
    answerOptionIds: integer("answer_option_ids").array(),
    // "open": celý text tak, jak ho účastník napsal.
    answerText: text("answer_text"),
    // "rating" (1–5) a "scale".
    answerValue: integer("answer_value"),
    // "pin_on_image": body normalizované k obrázku (x, y v rozsahu 0–1).
    answerPoints: jsonb("answer_points").$type<PinPoint[]>(),
    // Náhodné ID z localStorage účastníka — NENÍ to osobní údaj, jen
    // technický identifikátor prohlížeče pro tohle jedno hlasování.
    participantId: varchar("participant_id", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Jádro ochrany proti dvojitému hlasování — atomický DB constraint,
    // ne jen kontrola na aplikační úrovni (ta by měla race condition
    // při dvou souběžných requestech), viz zadání.
    uniqueIndex("votes_question_participant_unique").on(table.questionId, table.participantId),
  ]
);

// Počítadla pro rate limiting (lib/rate-limit.ts) — fixní okna, jeden řádek
// na (klíč, začátek okna). Postgres místo in-memory Map, protože na Vercelu
// běží víc instancí funkcí a paměť mezi nimi sdílená není. Staré řádky
// maže denní cron (app/api/cron/cleanup).
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: varchar("key", { length: 200 }).notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.windowStart] }),
    index("rate_limits_window_start_idx").on(table.windowStart),
  ]
);

// Evidence obrázků nahraných do Universal Content API (lib/images/). Každý
// upload sem zapíše řádek s ID média v Content API — podle toho se ověřuje,
// že URL ukládaná k otázce patří tomuhle hlasování, a maže se (Content API
// nemá výpis médií, úklid se proto řídí odsud). Řádky se nemažou, smazání
// souboru jen nastaví deleted_at.
export const pollImages = pgTable(
  "poll_images",
  {
    id: serial("id").primaryKey(),
    pollId: integer("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    storageId: varchar("storage_id", { length: 100 }).notNull(),
    url: varchar("url", { length: 1000 }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("poll_images_storage_id_unique").on(table.storageId),
    uniqueIndex("poll_images_url_unique").on(table.url),
    index("poll_images_poll_id_idx").on(table.pollId),
  ]
);

// Jednorázová žádost o dobrovolný příspěvek v přístupovém e-mailu
// (lib/polls/support-request.ts): nejvýš jedna na normalizovaný e-mail
// pořadatele. claimed_at = rezervace před odesláním (brání souběžnému
// duplicitnímu odeslání), sent_at = Resend e-mail přijal. Při chybě
// odeslání se řádek smaže, takže se žádost zkusí u další prezentace.
export const supportRequests = pgTable("support_requests", {
  email: varchar("email", { length: 320 }).primaryKey(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});
