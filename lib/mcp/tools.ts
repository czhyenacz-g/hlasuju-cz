import { z } from "zod";
import { LIMITS } from "../polls/limits.ts";
import { hasOptions, QUESTION_TYPES } from "../polls/question-types/catalog.ts";
import { parseTemplateXml, pollToTemplateXml, TemplateError } from "../polls/template-xml.ts";
import type { EditorQuestion } from "../polls/types.ts";
import { mcpConfig } from "./config.ts";
import { defineTool, type McpTool } from "./core.ts";

const createUrl = `${mcpConfig.url}/vytvorit`;
// Jen typy, které jde zadat čistě textem (bez obrázku a bez dalšího nastavení mezí).
const types = ["single", "multiple", "open", "ranking", "rating"] as const;

// Nástroje NESMÍ sahat do databáze: žádná hlasování, účastníci, výsledky ani moderátorské odkazy.
export const mcpTools: McpTool[] = [
  defineTool({
    name: "get_question_types",
    title: "Typy otázek a limity",
    description: "Returns the question types Hlasuju.cz supports and the limits for one poll, such as the number of questions and options.",
    about: "Vrátí typy otázek, které Hlasuju.cz umí, a limity jednoho hlasování.",
    input: z.object({}),
    example: {},
    run: () => ({
      question_types: QUESTION_TYPES.map((t) => ({ type: t.type, name: t.label, hint: t.hint, has_options: hasOptions(t.type) })),
      limits: { questions: LIMITS.MAX_QUESTIONS, options: [LIMITS.MIN_OPTIONS, LIMITS.MAX_OPTIONS], question_length: LIMITS.MAX_QUESTION_LENGTH, option_length: LIMITS.MAX_OPTION_LENGTH, title_length: LIMITS.MAX_TITLE_LENGTH, days_until_expiry: LIMITS.POLL_TTL_DAYS },
      create_url: createUrl,
    }),
  }),
  defineTool({
    name: "prepare_questionnaire_file",
    title: "Příprava dotazníku",
    description: "Turns questions into an XML file the user can upload at hlasuju.cz/vytvorit. It creates no poll and stores nothing. Options are required for single, multiple and ranking questions. For a quiz, mark correct answers by option position from 1.",
    about: "Převede otázky na soubor XML, který uživatel nahraje v editoru Hlasuju.cz. Žádné hlasování nezakládá a nic neukládá.",
    input: z.object({
      title: z.string().trim().max(LIMITS.MAX_TITLE_LENGTH).optional().describe("Název hlasování"),
      questions: z
        .array(
          z.object({
            text: z.string().trim().min(1).max(LIMITS.MAX_QUESTION_LENGTH).describe("Znění otázky"),
            type: z.enum(types).optional().describe("Typ otázky, výchozí single"),
            options: z.array(z.string().trim().min(1).max(LIMITS.MAX_OPTION_LENGTH)).max(LIMITS.MAX_OPTIONS).optional().describe("Možnosti odpovědi"),
            correct: z.array(z.number().int().min(1).max(LIMITS.MAX_OPTIONS)).max(LIMITS.MAX_OPTIONS).optional().describe("Pořadí správných možností od 1, jen u single a multiple"),
          })
        )
        .min(1)
        .max(LIMITS.MAX_QUESTIONS)
        .describe("Otázky v pořadí, v jakém se mají promítat"),
    }),
    example: { title: "Závěr školení", questions: [{ text: "Bylo tempo školení v pořádku?", type: "single", options: ["Ano", "Moc rychlé", "Moc pomalé"] }, { text: "Co vám chybělo?", type: "open" }] },
    run: ({ title, questions }) => {
      const slides: EditorQuestion[] = [];
      for (const [i, q] of questions.entries()) {
        const type = q.type ?? "single";
        const options = hasOptions(type) ? (q.options ?? []) : [];
        const fail = (reason: string) => ({ ok: false, question: i + 1, reason });
        if (hasOptions(type) && options.length < LIMITS.MIN_OPTIONS) return fail(`This question type needs ${LIMITS.MIN_OPTIONS} to ${LIMITS.MAX_OPTIONS} options.`);
        const correct = type === "single" || type === "multiple" ? [...new Set(q.correct ?? [])] : [];
        if (correct.some((n) => n > options.length) || (type === "single" && correct.length > 1)) return fail("The correct option positions do not match the options.");
        slides.push({
          id: i + 1, kind: "question", questionType: type, settings: null, text: q.text, body: null, resultsQuestionId: null, points: 1, speedBonus: false, showTimer: false, textCenter: false, status: "prepared", locked: false, voteCount: 0, images: [], link: null,
          options: options.map((text, n) => ({ id: n + 1, text })),
          correctOptionId: type === "single" ? (correct[0] ?? null) : null,
          correctAnswer: type === "multiple" && correct.length ? { optionIndexes: correct.map((n) => n - 1).sort((a, b) => a - b) } : null,
        });
      }
      const xml = pollToTemplateXml({ publicCode: "", title: title || null, pollStatus: "active", mode: "live", requireParticipantName: false, version: 1, backgroundImage: null, questions: slides }, new Date());
      try {
        // Stejná kontrola, jakou dělá editor při nahrání.
        parseTemplateXml(xml);
      } catch (error) {
        if (error instanceof TemplateError) return { ok: false, reason: error.message };
        throw error;
      }
      return { ok: true, filename: "hlasuju-dotaznik.xml", xml, next_step: `Save the XML as a file, open ${createUrl}, choose „Nahrát ze zálohy“, check the questions and create the poll yourself.` };
    },
  }),
];
