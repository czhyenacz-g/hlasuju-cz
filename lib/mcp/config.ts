import type { McpConfig } from "./core.ts";

// Jediný zdroj pravdy pro MCP server, /mcp, /llms.txt, /mcp.json a server.json.
// Po změně spusťte `node scripts/mcp-server-json.ts` a zvyšte `version`.
export const mcpConfig: McpConfig = {
  id: "hlasuju",
  visibility: "public",
  registryName: "com.darbujan/hlasuju",
  name: "Hlasuju.cz",
  url: "https://hlasuju.cz",
  lang: "cs",
  country: "CZ",
  description: "Živé hlasování, kvízy a ankety zdarma a bez registrace. Asistent připraví dotazník jako soubor k nahrání.",
  descriptionEn: "Free live polls, quizzes and surveys without sign-up. An assistant can prepare a questionnaire as a file you upload.",
  shortEn: "Free live polls and quizzes without sign-up; prepares questionnaire files you can upload.",
  problem: "Přednášející potřebuje rychle zapojit publikum a nechce kvůli tomu nikoho nutit k registraci nebo instalaci.",
  lead: "Asistent podle vašeho zadání sestaví otázky a vrátí soubor XML. Ten nahrajete na Hlasuju.cz, zkontrolujete a teprve potom hlasování sami vytvoříte.",
  audience: ["učitelé", "školitelé", "přednášející", "vedoucí porad"],
  topics: ["online hlasování", "kvízy", "ankety", "prezentace", "zpětná vazba"],
  capabilities: ["přehled typů otázek a limitů", "příprava dotazníku jako souboru k nahrání"],
  categories: ["Education", "Productivity"],
  keywords: ["live polling", "quiz", "survey", "audience response", "presentation", "Czech"],
  links: [
    { title: "Úvodní stránka", description: "Připojení kódem a vytvoření hlasování.", url: "/", category: "hlasování" },
    { title: "Vytvořit hlasování", description: "Editor. Tady jde nahrát i připravený soubor XML.", url: "/vytvorit", category: "hlasování" },
    { title: "Ankety pro web", description: "Anketa vložená do vlastních stránek.", url: "/ankety", category: "hlasování" },
    { title: "Hlasovací semafor", description: "Průběžná zpětná vazba během výkladu.", url: "/semafor", category: "hlasování" },
    { title: "Srovnání nástrojů", description: "Hlasuju.cz vedle nástrojů Mentimeter, Slido a Kahoot!", url: "/srovnani", category: "o webu" },
    { title: "Reference", description: "Kde se Hlasuju.cz použilo.", url: "/reference", category: "o webu" },
  ],
  examples: ["Připrav pro Hlasuju.cz kvíz o pěti otázkách z dějin 20. století.", "Jaké typy otázek Hlasuju.cz umí?", "Udělej z těchto bodů anketu na konec školení."],
  examplesEn: ["Prepare a five-question history quiz for Hlasuju.cz.", "Which question types does Hlasuju.cz support?", "Turn these points into a survey for the end of a training session."],
  dataNote: "Server nemá přístup k žádnému hlasování, účastníkům ani výsledkům a nic sám nezakládá. Zadání otázek se neukládá. Hlasování vyprší 30 dní po vytvoření.",
  dataNoteEn: "The server has no access to any poll, participants or results and creates nothing on its own. Submitted questions are not stored. Polls expire 30 days after they are created.",
  version: "1.0.0",
};
