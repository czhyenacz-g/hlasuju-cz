# Záloha a šablona dotazníku (XML)

Moderátor si stáhne obsah hlasování jako XML a později ho nahraje na
`/vytvorit` jako šablonu nového hlasování.

- **Export:** `GET /api/polls/moderator/<token>/template-xml` — tlačítko
  „⤓ Záloha (XML)“ v řízení (`ModeratorConsole`) a „Záloha dotazníku (XML)“
  v souhrnu (`ModeratorFinalSummary`). Soubor `hlasuju-<kód>-<YYYY-MM-DD>.xml`.
  Semafor nemá obsah → 400.
- **Import:** `/vytvorit` → „Nahrát ze zálohy (XML)“. Parsuje se v prohlížeči
  (`parseTemplateXml`), naplní editor, uživatel zkontroluje a uloží běžným
  „Vytvořit hlasování“ (server validuje jako vždy). Anketa pro web
  (`/ankety/vytvorit`) import nenabízí.
- **Co se nepřenáší:** e-mail moderátora, tokeny, kód pro účastníky, hlasy,
  jména, datum ukončení. Obrázky (slajdů i pozadí) jsou v XML jen informativně
  — jejich URL patří původnímu hlasování (po expiraci se mažou) — a import je
  vynechá s upozorněním.
- **Bezpečnost:** vlastní parser `lib/xml.ts` odmítá DOCTYPE / entity mimo
  standardní a číselné, max. 1 MB, zanoření max. 32. Limity a pravidla typů
  stejné jako při vytvoření (`LIMITS`, `validateSettings`, `validateCorrectAnswer`,
  `validateLinkInput`).

## Formát (verze 1)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<hlasuju-dotaznik version="1" exportedAt="2026-12-21T10:00:00.000Z" mode="live" requireParticipantName="false">
  <title>Název (nepovinné)</title>
  <backgroundImage url="…" width="1920" height="1080"/>   <!-- jen informativně -->
  <slides>
    <!-- kind: question | content | results | leaderboard (výchozí question) -->
    <!-- type: single | multiple | open | ranking | rating | scale | pin_on_image | number (výchozí single) -->
    <slide kind="question" type="multiple" points="1" speedBonus="false" showTimer="true">
      <text>Text otázky</text>
      <settings minSelections="1" maxSelections="2"/>   <!-- maxLength, scaleMin, scaleMax, minLabel, maxLabel, maxPoints, numberMin, numberMax -->
      <options>
        <option correct="true">A</option>               <!-- correct = správná odpověď (single: max. 1) -->
        <option>B</option>
      </options>
      <correctRanking/>                                  <!-- ranking: správné je pořadí možností -->
      <correctArea x="0.1" y="0.2" width="0.3" height="0.2"/>   <!-- pin_on_image, 0–1 -->
      <correctRange min="40" max="50"/>                  <!-- number -->
      <link url="https://…" label="Zdroj" showDuringVoting="true"/>
      <image url="…" width="800" height="600" alt="…"/>  <!-- jen informativně -->
    </slide>
    <slide kind="content" textCenter="false" showTimer="false">
      <text>Nadpis</text>
      <body>Odstavce oddělené prázdným řádkem.</body>
    </slide>
    <slide kind="results" resultsFor="1"><text/></slide>   <!-- resultsFor = pořadí (od 1) předchozí otázky -->
    <slide kind="leaderboard"><text>Pořadí</text></slide>
  </slides>
</hlasuju-dotaznik>
```

Booleany jen `true`/`false`, čísla celá (kromě `correctArea`). Chyba v souboru →
česká zpráva s číslem slajdu. Nová verze formátu = zvýšit `TEMPLATE_VERSION`
a importovat starší verze zpětně kompatibilně.
