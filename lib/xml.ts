// Minimální XML: zápis (escape) a striktní parser pro vlastní formáty webu
// (šablona dotazníku, lib/polls/template-xml.ts). Bez závislostí — běží
// v prohlížeči i v Node testech. Podporuje elementy, atributy, text,
// komentáře, CDATA, XML deklaraci a standardní + číselné entity. DOCTYPE
// a processing instructions (kromě deklarace) odmítá — šablona je data
// od uživatele, žádné externí entity ani rozšiřování textu.

export type XmlElement = {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Spojený text přímo v elementu (bez textu potomků). */
  text: string;
};

export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlParseError";
  }
}

const NAME_START = /[A-Za-z_]/;
const NAME_CHAR = /[A-Za-z0-9_.:-]/;
const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Pojistka proti patologicky zanořenému vstupu. */
const MAX_DEPTH = 32;

/** Escape pro text i hodnotu atributu (uvozovky). Odstraní znaky, které XML 1.0 nepovoluje. */
export function escapeXml(value: string): string {
  return value
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeEntities(raw: string, position: number): string {
  return raw.replace(/&([^;\s&]*);?/g, (match, body: string) => {
    if (!match.endsWith(";")) throw new XmlParseError(`Neukončená entita na pozici ${position}.`);
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      if (!Number.isFinite(code) || code > 0x10ffff) throw new XmlParseError(`Neplatná entita &${body}; na pozici ${position}.`);
      return String.fromCodePoint(code);
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff) throw new XmlParseError(`Neplatná entita &${body}; na pozici ${position}.`);
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body];
    if (named === undefined) throw new XmlParseError(`Neznámá entita &${body}; na pozici ${position}.`);
    return named;
  });
}

/** Rozparsuje dokument a vrátí kořenový element. Při jakékoli chybě vyhodí XmlParseError. */
export function parseXml(source: string): XmlElement {
  let pos = source.charCodeAt(0) === 0xfeff ? 1 : 0;

  const fail = (message: string): never => {
    throw new XmlParseError(`${message} (pozice ${pos}).`);
  };

  function skipWhitespace() {
    while (pos < source.length && /\s/.test(source[pos])) pos++;
  }

  /** Komentáře, deklarace a bílé znaky mezi elementy (prolog / epilog). */
  function skipMisc(allowDeclaration: boolean) {
    for (;;) {
      skipWhitespace();
      if (source.startsWith("<!--", pos)) {
        const end = source.indexOf("-->", pos + 4);
        if (end === -1) fail("Neukončený komentář");
        pos = end + 3;
      } else if (source.startsWith("<?xml", pos) && allowDeclaration) {
        const end = source.indexOf("?>", pos);
        if (end === -1) fail("Neukončená XML deklarace");
        pos = end + 2;
        allowDeclaration = false;
      } else if (source.startsWith("<!DOCTYPE", pos) || source.startsWith("<!doctype", pos)) {
        fail("DOCTYPE není povolený");
      } else if (source.startsWith("<?", pos)) {
        fail("Instrukce zpracování nejsou povolené");
      } else {
        return;
      }
    }
  }

  function readName(): string {
    const start = pos;
    if (!NAME_START.test(source[pos] ?? "")) fail("Očekáván název elementu nebo atributu");
    while (pos < source.length && NAME_CHAR.test(source[pos])) pos++;
    return source.slice(start, pos);
  }

  function readElement(depth: number): XmlElement {
    if (depth > MAX_DEPTH) fail("Příliš hluboké zanoření");
    if (source[pos] !== "<") fail("Očekáván element");
    pos++;
    const name = readName();
    const attrs: Record<string, string> = {};

    for (;;) {
      skipWhitespace();
      if (source.startsWith("/>", pos)) {
        pos += 2;
        return { name, attrs, children: [], text: "" };
      }
      if (source[pos] === ">") {
        pos++;
        break;
      }
      const attrName = readName();
      skipWhitespace();
      if (source[pos] !== "=") fail(`Atribut ${attrName} nemá hodnotu`);
      pos++;
      skipWhitespace();
      const quote = source[pos];
      if (quote !== '"' && quote !== "'") fail(`Hodnota atributu ${attrName} musí být v uvozovkách`);
      const end = source.indexOf(quote, pos + 1);
      if (end === -1) fail(`Neukončená hodnota atributu ${attrName}`);
      const raw = source.slice(pos + 1, end);
      if (raw.includes("<")) fail(`Hodnota atributu ${attrName} obsahuje <`);
      if (Object.hasOwn(attrs, attrName)) fail(`Atribut ${attrName} je uveden dvakrát`);
      attrs[attrName] = decodeEntities(raw, pos);
      pos = end + 1;
    }

    const children: XmlElement[] = [];
    let text = "";
    for (;;) {
      if (pos >= source.length) fail(`Neukončený element <${name}>`);
      if (source.startsWith("</", pos)) {
        pos += 2;
        const closing = readName();
        if (closing !== name) fail(`Element <${name}> je ukončen značkou </${closing}>`);
        skipWhitespace();
        if (source[pos] !== ">") fail(`Neukončená značka </${closing}>`);
        pos++;
        return { name, attrs, children, text };
      }
      if (source.startsWith("<!--", pos)) {
        const end = source.indexOf("-->", pos + 4);
        if (end === -1) fail("Neukončený komentář");
        pos = end + 3;
      } else if (source.startsWith("<![CDATA[", pos)) {
        const end = source.indexOf("]]>", pos + 9);
        if (end === -1) fail("Neukončená sekce CDATA");
        text += source.slice(pos + 9, end);
        pos = end + 3;
      } else if (source.startsWith("<!", pos) || source.startsWith("<?", pos)) {
        fail("Nepovolená konstrukce uvnitř elementu");
      } else if (source[pos] === "<") {
        children.push(readElement(depth + 1));
      } else {
        const next = source.indexOf("<", pos);
        const end = next === -1 ? source.length : next;
        text += decodeEntities(source.slice(pos, end), pos);
        pos = end;
      }
    }
  }

  skipMisc(true);
  if (pos >= source.length) fail("Dokument je prázdný");
  const root = readElement(0);
  skipMisc(false);
  if (pos < source.length) fail("Za kořenovým elementem je další obsah");
  return root;
}
