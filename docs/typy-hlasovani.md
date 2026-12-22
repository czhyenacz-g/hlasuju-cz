# Typy hlasování

Každá otázka má typ (`questions.question_type`) a případné nastavení
(`questions.settings`). Historické otázky jsou `single`.

| Typ | Název | Nastavení (výchozí) | Odpověď (`answer`) | Sloupec ve `votes` |
|---|---|---|---|---|
| `single` | Jedna možnost | — | `{ optionId }` | `option_id` |
| `multiple` | Více možností | `minSelections` (1), `maxSelections` (`null` = bez omezení) | `{ optionIds }` | `answer_option_ids` |
| `open` | Otevřená otázka | `maxLength` (500, nejvýš 2000) | `{ text }` | `answer_text` |
| `ranking` | Seřazení preferencí | — | `{ optionIds }` v pořadí | `answer_option_ids` |
| `rating` | Hodnocení hvězdičkami | — (pevně 1–5) | `{ value }` | `answer_value` |
| `scale` | Hodnoticí škála | `scaleMin` 0/1 (0), `scaleMax` 2–10 (10), `minLabel`, `maxLabel` | `{ value }` | `answer_value` |
| `pin_on_image` | Bod v obrázku | `maxPoints` 1–10 (1) | `{ points: [{x, y}] }` | `answer_points` |
| `number` | Číslo z rozmezí | `numberMin` (0), `numberMax` (100), celá čísla do ±1 000 000 000 | `{ value }` | `answer_value` |

Jeden hlas = jeden řádek = jeden účastník u jedné otázky. Unikátní index
`(question_id, participant_id)` proto brání opakovanému hlasování u všech
typů stejně. Odesílá se jen tlačítkem „Odeslat odpověď“, nikdy výběrem
(viz [audit-hlasovani.md](audit-hlasovani.md)). Původní tvar hlasu (`optionId` přímo v těle) dál funguje.

## Kde co je

- `lib/polls/question-types/` — `catalog` (názvy, tvary), `settings`
  (výchozí hodnoty a kontrola), `answers` (kontrola odpovědi, společná pro
  klienta i server), `results` (čisté výpočty), `load-results` (SQL součty),
  `question-answers` (výpis odpovědí a bodů), `csv`, `pins`, `heatmap`, `ordering`.
- `components/question-types/` — `AnswerForm` (odpovídání) a
  `QuestionResults` (vyhodnocení): jeden vstupní bod pro telefon, widget,
  plátno i správu.
- `app/vytvorit/QuestionTypeFields.tsx` — výběr typu a jeho nastavení.

Nový typ = položka v `catalog.ts` a větev v `settings`, `answers`,
`results`, `csv`, `describe`, `AnswerForm`, `QuestionResults` a `TypeSample`
(na většinu chybějících větví upozorní TypeScript).

## Pravidla

- `single`, `multiple` a `ranking` mají 2–10 možností (anketa na web
  nejvýš 5), ostatní typy žádné.
- Správná odpověď (`questions.correct_answer`, JSON) jde nastavit u typů
  `multiple`, `ranking`, `pin_on_image` a `number`. `single` dál používá
  `correct_option_id`. Body a bonus za rychlost jsou u každé otázky se
  správnou odpovědí. Hodnotí se jen celá shoda:
  - `multiple` — `{ optionIndexes }`: vybrané přesně tyto, žádná navíc ani méně;
  - `ranking` — `{ ranking: true }`: pořadí přesně jako v editoru
    (účastníci dostanou možnosti zamíchané);
  - `pin_on_image` — `{ area: {x, y, width, height} }` v souřadnicích 0–1,
    jen při `maxPoints` 1: bod uvnitř obdélníku včetně okraje;
  - `number` — `{ min, max }`: číslo v intervalu včetně mezí.
- Správná odpověď se posílá účastníkům až po uzavření otázky, nikdy
  během hlasování. Spuštěné otázce ji nejde změnit (409, změnilo by se
  zpětné vyhodnocení), stačí „Vynulovat“ nebo kopie hlasování.
- Po první odpovědi (živé hlasování: po spuštění) nejde změnit typ,
  nastavení, možnosti ani obrázek. Hlas se ověřuje pod zámkem řádku otázky,
  takže neprojde proti nastavení, které se mezitím změnilo.
- Moc dlouhá otevřená odpověď se odmítne, nikdy nezkrátí. Upraví se jen
  okraje, konce řádků a neviditelné řídicí znaky. Text se vždy vykresluje
  jako text, ne HTML.
- `pin_on_image` má právě jeden obrázek. Souřadnice jsou 0–1 vzhledem
  k obrázku (`0, 0` vlevo nahoře), nikdy pixely. Obrázek se nahrává až po
  vytvoření hlasování; když se to nepovede, otázka nejde spustit ani
  v ní hlasovat. Metadata (EXIF) odstraní úložiště při převodu na WebP.

## Vyhodnocení

- **Více možností:** procenta z počtu respondentů, součet může přesáhnout
  100 %. Zvlášť se uvádí respondenti a vybrané odpovědi.
- **Řazení (metoda Borda):** při N možnostech dostane 1. místo N−1 bodů,
  každé další o bod méně, poslední 0. Shodné body = shodné umístění
  a další místo se přeskočí (1, 2, 2, 4).
- **Hvězdičky a škála:** průměr, medián (u sudého počtu průměr dvou
  prostředních) a rozložení včetně hodnot bez hlasů.
- **Bod v obrázku:** body, teplotní mapa, nebo samotný obrázek. Mapa je
  odhad hustoty (Gaussovo jádro, sigma 3 % delší strany, vztažené
  k nejhustšímu místu) na pevné mřížce, takže vypadá stejně při každé
  velikosti. Nejsou to procenta hlasů.
- **Číslo z rozmezí:** průměr, medián a rozložení v nejvýš 20 sloupcích
  stejné šířky; sloupce uvnitř správného intervalu jsou zelené.

## Kdo co vidí

- Otevřené odpovědi a body vydává `/answers`: moderátorovi kdykoli,
  účastníkům podle stejných pravidel jako finální výsledky
  (`checkPublicResultsAccess`), vždy bez jmen.
- Jména vidí jen moderátor jmenovitého hlasování. U anonymního nejsou
  u otevřených odpovědí ani bodů žádná označení účastníků, ani v CSV.
- CSV a PNG stahuje jen moderátor. Obrázek pro PNG jde přes
  `/question-image`, protože prohlížeč nedovolí uložit plátno s obrázkem
  z cizí domény.

## CSV

`/results-csv` = celé hlasování, `?questionId=` = jedna otázka. Samé
`single` otázky mají původní formát, smíšené hlasování oddíl pro každou
otázku. Buňky, které by Excel vzal jako vzorec, začínají apostrofem.

## Omezení

- Otevřené odpovědi se nemoderují: ve veřejné anketě je po hlasu uvidí každý.
- Po nasazení nových typů se nevracet k verzi aplikace, která je nezná —
  otázky by zobrazila bez možností. Data zůstanou.
