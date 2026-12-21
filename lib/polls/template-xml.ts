// Záloha / šablona dotazníku v XML (docs/dotaznik-xml.md).
//
// Export: obsah hlasování z editoru (getEditorContent) → XML ke stažení.
// Import: XML → obsah pro editor na /vytvorit; uživatel ho zkontroluje
// a teprve „Vytvořit hlasování“ ho uloží (běžná validace na serveru).
//
// Do XML NEpatří: e-mail moderátora, tokeny, kód, hlasy, jména účastníků
// ani datum ukončení. Obrázky se zapisují jen informativně (URL patří
// původnímu hlasování a po jeho expiraci zmizí) a při importu se
// vynechají — v editoru je jde nahrát znovu.
//
// Čisté funkce bez serveru i Reactu: běží v prohlížeči i v Node testech.
import { escapeXml, parseXml, XmlParseError, type XmlElement } from "../xml.ts";
import { LIMITS } from "./limits.ts";
import { hasOptions, isQuestionType } from "./question-types/catalog.ts";
import { canHaveCorrectAnswer, validateCorrectAnswer } from "./question-types/correct.ts";
import { validateSettings } from "./question-types/settings.ts";
import { validateLinkInput } from "./validate.ts";
import type { CorrectAnswer, EditorContent, EditorQuestion, PollMode, QuestionSettings, SlideKind } from "./types.ts";

export const TEMPLATE_ROOT = "hlasuju-dotaznik";
export const TEMPLATE_VERSION = 1;
/** Větší soubor editor odmítne ještě před parsováním (60 slajdů se vejde s velkou rezervou). */
export const MAX_TEMPLATE_BYTES = 1024 * 1024;

const SLIDE_KINDS: readonly SlideKind[] = ["question", "content", "results", "leaderboard"];
const SETTINGS_KEYS = ["minSelections", "maxSelections", "maxLength", "scaleMin", "scaleMax", "minLabel", "maxLabel", "maxPoints", "numberMin", "numberMax"] as const;
const TEXT_SETTINGS = new Set<string>(["minLabel", "maxLabel"]);

export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

/** Výsledek importu: obsah ve tvaru editoru (syntetická ID) + co se vynechalo. */
export type ImportedTemplate = {
  title: string | null;
  mode: PollMode;
  requireParticipantName: boolean;
  questions: EditorQuestion[];
  /** Kolik obrázků (vč. pozadí) šablona měla — do nového hlasování se nepřenáší. */
  skippedImages: number;
};

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

type Attrs = Record<string, string | number | boolean | null | undefined>;

function attrs(values: Attrs): string {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => ` ${key}="${escapeXml(String(value))}"`)
    .join("");
}

function textElement(name: string, value: string, indent: string): string {
  return `${indent}<${name}>${escapeXml(value)}</${name}>\n`;
}

/** Název souboru ke stažení: hlasuju-<kód>-<YYYY-MM-DD>.xml. */
export function templateFilename(publicCode: string, exportedAt: Date): string {
  return `hlasuju-${publicCode.replace(/[^A-Za-z0-9]/g, "")}-${exportedAt.toISOString().slice(0, 10)}.xml`;
}

export function pollToTemplateXml(content: EditorContent, exportedAt: Date): string {
  const positionById = new Map(content.questions.map((question, index) => [question.id, index + 1]));
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<!-- Záloha dotazníku z Hlasuju.cz. Jako šablonu ji nahrajete na https://hlasuju.cz/vytvorit („Nahrát ze zálohy“). -->\n`;
  xml += `<${TEMPLATE_ROOT}${attrs({ version: TEMPLATE_VERSION, exportedAt: exportedAt.toISOString(), mode: content.mode, requireParticipantName: content.requireParticipantName })}>\n`;
  if (content.title) xml += textElement("title", content.title, "  ");
  if (content.backgroundImage) xml += `  <backgroundImage${attrs(content.backgroundImage)}/>\n`;
  xml += `  <slides>\n`;

  for (const question of content.questions) {
    const scoredOptions = new Set<number>();
    if (question.correctOptionId !== null) {
      const index = question.options.findIndex((option) => option.id === question.correctOptionId);
      if (index !== -1) scoredOptions.add(index);
    }
    const answer = question.correctAnswer;
    if (answer && "optionIndexes" in answer) for (const index of answer.optionIndexes) scoredOptions.add(index);

    const isQuestion = question.kind === "question";
    xml += `    <slide${attrs({
      kind: question.kind,
      type: isQuestion ? question.questionType : undefined,
      points: isQuestion ? question.points : undefined,
      speedBonus: isQuestion ? question.speedBonus : undefined,
      showTimer: question.showTimer,
      textCenter: question.kind === "content" ? question.textCenter : undefined,
      resultsFor: question.kind === "results" && question.resultsQuestionId ? positionById.get(question.resultsQuestionId) : undefined,
    })}>\n`;
    xml += textElement("text", question.text, "      ");
    if (question.body) xml += textElement("body", question.body, "      ");

    if (isQuestion) {
      const settings = Object.fromEntries(SETTINGS_KEYS.filter((key) => question.settings?.[key] !== undefined).map((key) => [key, question.settings?.[key]]));
      if (Object.keys(settings).length) xml += `      <settings${attrs(settings)}/>\n`;
      if (question.options.length) {
        xml += `      <options>\n`;
        question.options.forEach((option, index) => {
          xml += `        <option${attrs({ correct: scoredOptions.has(index) ? true : undefined })}>${escapeXml(option.text)}</option>\n`;
        });
        xml += `      </options>\n`;
      }
      if (answer && "ranking" in answer) xml += `      <correctRanking/>\n`;
      if (answer && "area" in answer) xml += `      <correctArea${attrs(answer.area)}/>\n`;
      if (answer && "min" in answer) xml += `      <correctRange${attrs({ min: answer.min, max: answer.max })}/>\n`;
    }
    if (question.link) xml += `      <link${attrs({ url: question.link.url, label: question.link.label, showDuringVoting: question.link.showDuringVoting })}/>\n`;
    for (const image of question.images) xml += `      <image${attrs({ url: image.url, width: image.width, height: image.height, alt: image.alt })}/>\n`;
    xml += `    </slide>\n`;
  }

  xml += `  </slides>\n</${TEMPLATE_ROOT}>\n`;
  return xml;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function child(element: XmlElement, name: string): XmlElement | undefined {
  return element.children.find((item) => item.name === name);
}

function children(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter((item) => item.name === name);
}

function bool(value: string | undefined, fallback: boolean, where: string): boolean {
  if (value === undefined) return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new TemplateError(`${where}: hodnota „${value}“ musí být true nebo false.`);
}

function integer(value: string | undefined, where: string): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^-?\d+$/.test(value.trim()) || !Number.isSafeInteger(number)) throw new TemplateError(`${where}: „${value}“ není celé číslo.`);
  return number;
}

function decimal(value: string | undefined, where: string): number {
  const number = Number(value);
  if (value === undefined || value.trim() === "" || !Number.isFinite(number)) throw new TemplateError(`${where}: „${value ?? ""}“ není číslo.`);
  return number;
}

function limitedText(value: string, max: number, where: string): string {
  const text = value.trim();
  if (text.length > max) throw new TemplateError(`${where}: text je delší než ${max} znaků.`);
  return text;
}

function parseSettings(slide: XmlElement, where: string): QuestionSettings | null {
  const element = child(slide, "settings");
  if (!element) return null;
  const settings: Record<string, string | number | null> = {};
  for (const key of SETTINGS_KEYS) {
    const raw = element.attrs[key];
    if (raw === undefined) continue;
    settings[key] = TEXT_SETTINGS.has(key) ? raw : key === "maxSelections" && raw === "" ? null : (integer(raw, `${where}, nastavení ${key}`) as number);
  }
  return settings as QuestionSettings;
}

function parseCorrectAnswer(slide: XmlElement, type: EditorQuestion["questionType"], correctIndexes: number[], where: string): CorrectAnswer | null {
  if (type === "multiple") return correctIndexes.length ? { optionIndexes: correctIndexes } : null;
  if (type === "ranking") return child(slide, "correctRanking") ? { ranking: true } : null;
  if (type === "pin_on_image") {
    const area = child(slide, "correctArea");
    if (!area) return null;
    return {
      area: {
        x: decimal(area.attrs.x, `${where}, správná oblast`),
        y: decimal(area.attrs.y, `${where}, správná oblast`),
        width: decimal(area.attrs.width, `${where}, správná oblast`),
        height: decimal(area.attrs.height, `${where}, správná oblast`),
      },
    };
  }
  if (type === "number") {
    const range = child(slide, "correctRange");
    if (!range) return null;
    return { min: integer(range.attrs.min, `${where}, správný interval`) as number, max: integer(range.attrs.max, `${where}, správný interval`) as number };
  }
  return null;
}

/**
 * Přečte šablonu. Chybný soubor → TemplateError s českou zprávou, která
 * říká, co a kde je špatně (číslo slajdu). Limity a pravidla typů jsou
 * stejné jako při vytvoření hlasování; server je stejně ověří znovu.
 */
export function parseTemplateXml(source: string): ImportedTemplate {
  if (source.length > MAX_TEMPLATE_BYTES) throw new TemplateError("Soubor je příliš velký — záloha dotazníku má nejvýš 1 MB.");

  let root: XmlElement;
  try {
    root = parseXml(source);
  } catch (error) {
    if (error instanceof XmlParseError) throw new TemplateError(`Soubor není platné XML: ${error.message}`);
    throw error;
  }
  if (root.name !== TEMPLATE_ROOT) throw new TemplateError("Tohle není záloha dotazníku z Hlasuju.cz (chybí kořen <hlasuju-dotaznik>).");
  const version = integer(root.attrs.version, "Verze formátu");
  if (version !== TEMPLATE_VERSION) throw new TemplateError(`Nepodporovaná verze zálohy (${root.attrs.version ?? "chybí"}). Podporujeme verzi ${TEMPLATE_VERSION}.`);

  const mode = (root.attrs.mode ?? "live") as PollMode;
  if (mode !== "live" && mode !== "self_service") throw new TemplateError(`Neznámý režim „${root.attrs.mode}“.`);
  const requireParticipantName = bool(root.attrs.requireParticipantName, false, "Jmenovité hlasování");
  const titleElement = child(root, "title");
  const title = titleElement ? limitedText(titleElement.text, LIMITS.MAX_TITLE_LENGTH, "Název") || null : null;

  const slidesElement = child(root, "slides");
  const slides = slidesElement ? children(slidesElement, "slide") : [];
  if (slides.length === 0) throw new TemplateError("Záloha neobsahuje žádný slajd.");
  if (slides.length > LIMITS.MAX_SLIDES) throw new TemplateError(`Záloha má ${slides.length} slajdů, hlasování jich může mít nejvýš ${LIMITS.MAX_SLIDES}.`);

  let skippedImages = child(root, "backgroundImage") ? 1 : 0;
  let nextOptionId = 1;
  const questions: EditorQuestion[] = slides.map((slide, index) => {
    const where = `Slajd ${index + 1}`;
    const kind = (slide.attrs.kind ?? "question") as SlideKind;
    if (!SLIDE_KINDS.includes(kind)) throw new TemplateError(`${where}: neznámý typ slajdu „${slide.attrs.kind}“.`);
    const isQuestion = kind === "question";
    const rawType = slide.attrs.type ?? "single";
    if (isQuestion && !isQuestionType(rawType)) throw new TemplateError(`${where}: neznámý typ otázky „${rawType}“.`);
    const questionType = isQuestion ? (rawType as EditorQuestion["questionType"]) : "single";

    const textElement = child(slide, "text");
    const text = limitedText(textElement?.text ?? "", LIMITS.MAX_QUESTION_LENGTH, `${where}, text`);
    if (isQuestion && !text) throw new TemplateError(`${where}: otázka nemá text.`);
    const bodyElement = child(slide, "body");
    const body = kind === "content" && bodyElement ? limitedText(bodyElement.text, LIMITS.MAX_SLIDE_BODY_LENGTH, `${where}, text slajdu`) || null : null;

    const optionElements = isQuestion && hasOptions(questionType) ? children(child(slide, "options") ?? { name: "", attrs: {}, children: [], text: "" }, "option") : [];
    if (isQuestion && hasOptions(questionType) && (optionElements.length < LIMITS.MIN_OPTIONS || optionElements.length > LIMITS.MAX_OPTIONS)) {
      throw new TemplateError(`${where}: otázka potřebuje ${LIMITS.MIN_OPTIONS}–${LIMITS.MAX_OPTIONS} odpovědí (má ${optionElements.length}).`);
    }
    const options = optionElements.map((option, optionIndex) => ({
      id: nextOptionId++,
      text: limitedText(option.text, LIMITS.MAX_OPTION_LENGTH, `${where}, odpověď ${optionIndex + 1}`),
    }));
    if (options.some((option) => !option.text)) throw new TemplateError(`${where}: některá odpověď je prázdná.`);
    const correctIndexes = optionElements.flatMap((option, optionIndex) => (bool(option.attrs.correct, false, `${where}, odpověď ${optionIndex + 1}`) ? [optionIndex] : []));

    let settings: QuestionSettings | null = null;
    let correctOptionId: number | null = null;
    let correctAnswer: CorrectAnswer | null = null;
    if (isQuestion) {
      const checkedSettings = validateSettings(questionType, parseSettings(slide, where), options.length);
      if (!checkedSettings.ok) throw new TemplateError(`${where}: ${checkedSettings.error}`);
      settings = checkedSettings.value;
      if (questionType === "single") {
        if (correctIndexes.length > 1) throw new TemplateError(`${where}: otázka s jednou odpovědí může mít jen jednu správnou.`);
        correctOptionId = correctIndexes.length ? options[correctIndexes[0]].id : null;
      } else if (canHaveCorrectAnswer(questionType)) {
        const checked = validateCorrectAnswer(questionType, parseCorrectAnswer(slide, questionType, correctIndexes, where), options.length, settings);
        if (!checked.ok) throw new TemplateError(`${where}: ${checked.error}`);
        correctAnswer = checked.value;
      }
    }

    const points = isQuestion ? integer(slide.attrs.points, `${where}, body`) ?? 1 : 1;
    if (points < 1 || points > LIMITS.MAX_POINTS) throw new TemplateError(`${where}: body musí být 1–${LIMITS.MAX_POINTS}.`);

    let resultsQuestionId: number | null = null;
    if (kind === "results") {
      const target = integer(slide.attrs.resultsFor, `${where}, výsledky otázky`);
      if (target !== undefined) {
        const targetSlide = slides[target - 1];
        if (!targetSlide || target - 1 >= index || (targetSlide.attrs.kind ?? "question") !== "question") {
          throw new TemplateError(`${where}: výsledky musí ukazovat některou předchozí otázku (resultsFor="${target}").`);
        }
        resultsQuestionId = target;
      }
    }

    const linkElement = child(slide, "link");
    let link: EditorQuestion["link"] = null;
    if (linkElement) {
      const checked = validateLinkInput({
        url: linkElement.attrs.url ?? "",
        label: linkElement.attrs.label ?? null,
        showDuringVoting: bool(linkElement.attrs.showDuringVoting, false, `${where}, odkaz`),
      });
      if (!checked.ok) throw new TemplateError(`${where}: ${checked.error}`);
      link = checked.value;
    }

    skippedImages += children(slide, "image").length;

    return {
      // Syntetické ID = pořadí slajdu (1…n); resultsQuestionId míří na stejná čísla.
      id: index + 1,
      kind,
      questionType,
      settings,
      text,
      body,
      resultsQuestionId,
      points,
      speedBonus: isQuestion ? bool(slide.attrs.speedBonus, false, `${where}, bonus za rychlost`) : false,
      showTimer: bool(slide.attrs.showTimer, isQuestion, `${where}, zobrazovat čas`),
      textCenter: kind === "content" ? bool(slide.attrs.textCenter, false, `${where}, text na střed`) : false,
      status: "prepared",
      locked: false,
      voteCount: 0,
      images: [],
      link,
      options,
      correctOptionId,
      correctAnswer,
    };
  });

  const questionCount = questions.filter((question) => question.kind === "question").length;
  if (questionCount > LIMITS.MAX_QUESTIONS) throw new TemplateError(`Záloha má ${questionCount} otázek, hlasování jich může mít nejvýš ${LIMITS.MAX_QUESTIONS}.`);

  return { title, mode, requireParticipantName, questions, skippedImages };
}
