import "server-only";
import { SITE_URL } from "../../app/config/site.ts";
import { toCsv, type CsvCell } from "../csv.ts";
import { LIMITS } from "../polls/limits.ts";
import { countLabel, formatNumber, plural, QUESTION_TYPE_LABEL } from "../polls/question-types/catalog.ts";
import { questionCsvRows, scoredOf, type CsvQuestion, type ExportAnswer } from "../polls/question-types/csv.ts";
import { percentOf } from "../polls/question-types/results.ts";
import type { CorrectAnswer, QuestionResults, QuestionSettings, QuestionType } from "../polls/types.ts";
import { correctOptionIdsOf, describeCorrectAnswer, isScored } from "../polls/question-types/correct.ts";
import { button, emailLayout, emailStyles, escapeHtml } from "./layout.ts";

export type ResultsEmailQuestion = {
  text: string;
  options: { id?: number; text: string; votes: number }[];
  totalVotes: number;
  /** Nepovinná správná odpověď — u ní ✓ v e-mailu a „ano“ v CSV. */
  correctOptionId?: number | null;
  /** Bez typu = jedna možnost. */
  questionType?: QuestionType;
  settings?: QuestionSettings | null;
  results?: QuestionResults;
  correctAnswer?: CorrectAnswer | null;
  correctCount?: number | null;
  /** Jednotlivé odpovědi (otevřené, body v obrázku) do CSV. */
  answers?: ExportAnswer[];
};

function toCsvQuestion(question: ResultsEmailQuestion): CsvQuestion {
  return {
    ...question,
    questionType: question.questionType ?? "single",
    settings: question.settings ?? null,
    results: question.results ?? { type: "single", selections: question.totalVotes },
  };
}

function isCorrect(question: ResultsEmailQuestion, option: ResultsEmailQuestion["options"][number]): boolean {
  return option.id !== undefined && correctOptionIdsOf(scoredOf(toCsvQuestion(question))).includes(option.id);
}

/** „Správná odpověď: … · správně N z M“ (prázdné = otázka bez správné odpovědi). */
function correctNote(question: ResultsEmailQuestion): string {
  const csv = toCsvQuestion(question);
  const scored = scoredOf(csv);
  if (!isScored(scored)) return "";
  const text = (id: number) => question.options.find((option) => option.id === id)?.text;
  const answer = question.questionType === "multiple" || (question.questionType ?? "single") === "single" ? "" : `Správná odpověď: ${describeCorrectAnswer(scored, text)}`;
  const count = question.correctCount == null ? "" : `správně ${question.correctCount} z ${question.totalVotes}`;
  return [answer, count].filter(Boolean).join(" · ");
}

export type ResultsEmailInput = {
  title: string | null;
  publicCode: string;
  createdAt: Date;
  uniqueParticipants: number;
  questions: ResultsEmailQuestion[];
  /** Jen jmenovité hlasování: individuální odpovědi → druhá CSV příloha. */
  responses?: ResponsesCsvRow[];
};

export type ResponsesCsvRow = { questionPosition: number; questionText: string; label: string; optionText: string; correct: boolean | null };

/** Celá procenta; součet nemusí dát přesně 100 (zaokrouhlení), stejně jako na webu. */
export function percent(votes: number, total: number): number {
  return percentOf(votes, total);
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("cs-CZ", { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Prague" }).format(date);
}

/** Individuální odpovědi (jen moderátor jmenovitého hlasování). Číslo otázky = pořadí mezi spuštěnými. */
export function buildResponsesCsv(responses: ResponsesCsvRow[]): string {
  const numbers = new Map([...new Set(responses.map((row) => row.questionPosition))].sort((a, b) => a - b).map((position, index) => [position, index + 1]));
  return toCsv([
    ["Otázka", "Účastník", "Odpověď", "Výsledek"],
    ...responses.map((row) => [
      `${numbers.get(row.questionPosition)}. ${row.questionText}`,
      row.label,
      row.optionText,
      row.correct === null ? "" : row.correct ? "správně" : "nesprávně",
    ]),
  ]);
}

/**
 * Souhrnné CSV. Samé otázky s jednou možností = původní jedna tabulka
 * (beze změny formátu). Jakmile hlasování obsahuje jiný typ, má každá
 * otázka vlastní oddíl se sloupci podle typu, oddělený prázdným řádkem.
 */
export function buildResultsCsv(input: Pick<ResultsEmailInput, "questions">): string {
  if (input.questions.some((question) => (question.questionType ?? "single") !== "single")) {
    return toCsv(
      input.questions.flatMap((raw, index) => {
        const question = toCsvQuestion(raw);
        return [
          ...(index > 0 ? [[]] : []),
          [`${index + 1}. ${question.text}`, QUESTION_TYPE_LABEL[question.questionType]],
          ...questionCsvRows(question),
        ] as CsvCell[][];
      })
    );
  }
  const rows: (string | number)[][] = [["Otázka", "Odpověď", "Hlasy", "Procenta", "Správná"]];
  input.questions.forEach((question, index) => {
    for (const option of question.options) {
      rows.push([
        `${index + 1}. ${question.text}`,
        option.text,
        option.votes,
        `${percent(option.votes, question.totalVotes)} %`,
        isCorrect(question, option) ? "ano" : "",
      ]);
    }
  });
  return toCsv(rows);
}

function votesWord(count: number) {
  if (count === 1) return "hlas";
  if (count >= 2 && count <= 4) return "hlasy";
  return "hlasů";
}

function typedText(question: ResultsEmailQuestion, index: number): string[] {
  const { rows, note } = emailRows(toCsvQuestion(question));
  const correct = correctNote(question);
  return [`${index + 1}. ${question.text}`, ...rows.map((row) => `   ${row.label}: ${row.count}`), `   ${note}`, ...(correct ? [`   ✓ ${correct}`] : []), ""];
}

type EmailRow = { label: string; count: string; percent: number; correct?: boolean };

/** Řádky výsledku jedné otázky pro e-mail (HTML i text) podle typu. */
function emailRows(question: CsvQuestion): { rows: EmailRow[]; note: string } {
  const { results, totalVotes } = question;
  const total = `Celkem ${countLabel(question.questionType, totalVotes)}`;
  switch (results.type) {
    case "ranking": {
      const max = Math.max(1, totalVotes * (results.rows.length - 1));
      return {
        rows: results.rows.map((row) => ({
          label: `${row.rank}. ${row.text}`,
          count: `${row.points} ${plural(row.points, "bod", "body", "bodů")}${row.averagePlace === null ? "" : `, průměrně ${formatNumber(row.averagePlace)}. místo`}`,
          percent: Math.round((row.points / max) * 100),
        })),
        note: `${total} · body metodou Borda`,
      };
    }
    case "rating":
    case "scale":
      return {
        rows: results.distribution.map((row) => ({
          label: results.type === "rating" ? "★".repeat(row.value) : String(row.value),
          count: `${percent(row.count, totalVotes)} % (${row.count})`,
          percent: percent(row.count, totalVotes),
        })),
        note: results.average === null ? total : `${total} · průměr ${formatNumber(results.average)} · medián ${formatNumber(results.median ?? 0)}`,
      };
    case "number":
      return {
        rows: results.bins
          .filter((bin) => bin.count > 0)
          .map((bin) => ({ label: bin.from === bin.to ? String(bin.from) : `${bin.from}–${bin.to}`, count: `${percent(bin.count, totalVotes)} % (${bin.count})`, percent: percent(bin.count, totalVotes) })),
        note: results.average === null ? total : `${total} · průměr ${formatNumber(results.average)} · medián ${formatNumber(results.median ?? 0)}`,
      };
    case "open":
      return { rows: [], note: `${total} · úplné znění odpovědí je v přiložené tabulce` };
    case "pin_on_image":
      return { rows: [], note: `${total} · označených bodů: ${results.totalPoints} · souřadnice jsou v přiložené tabulce` };
    default:
      return {
        rows: question.options.map((option) => ({ label: `${option.id !== undefined && correctOptionIdsOf(scoredOf(question)).includes(option.id) ? "✓ " : ""}${option.text}`, count: `${percent(option.votes, totalVotes)} % (${option.votes})`, percent: percent(option.votes, totalVotes) })),
        note: results.type === "multiple" ? `${total} · vybraných odpovědí: ${results.selections} · součet procent může přesáhnout 100 %` : total,
      };
  }
}

export function buildResultsEmail(input: ResultsEmailInput) {
  const { MUTED, BRAND, LAVENDER, LINE } = emailStyles;
  const title = input.title?.trim() || "Hlasování";
  const resultsUrl = `${SITE_URL}/${input.publicCode}`;
  const date = formatDate(input.createdAt);
  const subject = `Výsledky: ${title} – Hlasuju.cz`;

  const questionsHtml = input.questions
    .map((question, index) => {
      if ((question.questionType ?? "single") !== "single") {
        const typed = emailRows(toCsvQuestion(question));
        const typedCorrect = correctNote(question);
        const typedRows = typed.rows
          .map(
            (row) => `<tr><td style="padding:6px 0 2px;font-size:15px">${escapeHtml(row.label)}</td><td align="right" style="padding:6px 0 2px;font-size:15px"><strong>${escapeHtml(row.count)}</strong></td></tr>
<tr><td colspan="2" style="padding:0 0 4px"><div style="background:${LAVENDER};border-radius:6px;height:8px"><div style="background:${BRAND};border-radius:6px;height:8px;width:${row.percent}%"></div></div></td></tr>`
          )
          .join("");
        return `<div style="margin:0 0 20px;padding:16px;border:1px solid ${LINE};border-radius:14px">
<p style="margin:0 0 8px;font-size:16px;font-weight:700">${index + 1}. ${escapeHtml(question.text)}</p>
${typedRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${typedRows}</table>` : ""}
<p style="margin:8px 0 0;font-size:13px;color:${MUTED}">${escapeHtml(typed.note)}</p>${typedCorrect ? `<p style="margin:4px 0 0;font-size:13px;color:#1f7a4d">✓ ${escapeHtml(typedCorrect)}</p>` : ""}</div>`;
      }
      const rows = question.options
        .map((option) => {
          const pct = percent(option.votes, question.totalVotes);
          const mark = isCorrect(question, option) ? `<strong style="color:#1f7a4d">✓ </strong>` : "";
          const note = isCorrect(question, option) ? ` <span style="font-size:13px;color:#1f7a4d">(správná odpověď)</span>` : "";
          return `<tr><td style="padding:6px 0 2px;font-size:15px">${mark}${escapeHtml(option.text)}${note}</td><td align="right" style="padding:6px 0 2px;font-size:15px;white-space:nowrap"><strong>${pct} %</strong> <span style="color:${MUTED}">· ${option.votes} ${votesWord(option.votes)}</span></td></tr>
<tr><td colspan="2" style="padding:0 0 4px"><div style="background:${LAVENDER};border-radius:6px;height:8px"><div style="background:${BRAND};border-radius:6px;height:8px;width:${pct}%"></div></div></td></tr>`;
        })
        .join("");
      return `<div style="margin:0 0 20px;padding:16px;border:1px solid ${LINE};border-radius:14px">
<p style="margin:0 0 8px;font-size:16px;font-weight:700">${index + 1}. ${escapeHtml(question.text)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:8px 0 0;font-size:13px;color:${MUTED}">Celkem ${question.totalVotes} ${votesWord(question.totalVotes)}</p>${correctNote(question) ? `<p style="margin:4px 0 0;font-size:13px;color:#1f7a4d">✓ ${escapeHtml(correctNote(question))}</p>` : ""}</div>`;
    })
    .join("");

  const html = emailLayout({
    preheader: `${input.questions.length} otázek · ${input.uniqueParticipants} účastníků`,
    heading: `Výsledky: ${title}`,
    body: `
<p style="margin:0 0 20px;font-size:15px;color:${MUTED}">${escapeHtml(date)} · kód ${escapeHtml(input.publicCode)} · účastníků: <strong style="color:inherit">${input.uniqueParticipants}</strong></p>
${questionsHtml || `<p style="font-size:15px">Žádná otázka nebyla spuštěna.</p>`}
<p style="margin:8px 0 6px">${button(resultsUrl, "Zobrazit výsledky na webu")}</p>
<p style="margin:0;font-size:13px;color:${MUTED}">Výsledky jsou na webu dostupné nejméně ${LIMITS.POLL_TTL_DAYS} dní od ukončení hlasování. ${input.responses ? "V příloze jsou tabulky (CSV) pro Excel: souhrn a jmenovité odpovědi účastníků (osobní údaje – nepřeposílejte je dál)." : "V příloze je tabulka (CSV) pro Excel."}</p>`,
  });

  const text = [
    `Výsledky: ${title}`,
    `${date} · kód ${input.publicCode} · účastníků: ${input.uniqueParticipants}`,
    "",
    ...input.questions.flatMap((question, index) => (question.questionType ?? "single") !== "single" ? typedText(question, index) : [
      `${index + 1}. ${question.text}`,
      ...question.options.map(
        (option) =>
          `   ${isCorrect(question, option) ? "✓ " : ""}${option.text}: ${percent(option.votes, question.totalVotes)} % (${option.votes} ${votesWord(option.votes)})${isCorrect(question, option) ? " – správná odpověď" : ""}`
      ),
      `   Celkem ${question.totalVotes} ${votesWord(question.totalVotes)}`,
      ...(correctNote(question) ? [`   ✓ ${correctNote(question)}`] : []),
      "",
    ]),
    `Výsledky na webu: ${resultsUrl}`,
    "",
    "hlasuju.cz",
  ].join("\n");

  return {
    subject,
    html,
    text,
    attachments: [
      { filename: `vysledky-${input.publicCode}.csv`, content: buildResultsCsv(input), contentType: "text/csv; charset=utf-8" },
      ...(input.responses
        ? [{ filename: `odpovedi-${input.publicCode}.csv`, content: buildResponsesCsv(input.responses), contentType: "text/csv; charset=utf-8" }]
        : []),
    ],
  };
}
