# VISION — Hlasuju.cz

> **Strategická vize:** Standardní interaktivní nástroj českých škol a školitelů.
> Je to **ambice**, ne tvrzení, že toto postavení už máme.
>
> Iniciativa Thinking Big 2027–2031 · vytvořeno 2026-11-28 · další revize nejpozději 2027-03-01
> Centrální přehled portfolia: `/srv/projects/THINKING_BIG_2031.md`

## Jak s tímto dokumentem pracovat

- **Před větší změnou** (nový režim hlasování, nová funkce pro moderátora, monetizace, veřejné
  texty) si přečti tento soubor a v plánu nebo Final Reportu krátce zhodnoť pět kritérií (dole).
  Drobné opravy a údržbu tím nezatěžuj.
- **Měřítkem je učitel pět minut před hodinou.** Každá funkce, která mu přidá krok, musí
  přinést víc, než stojí.
- Technická pravidla jsou v `README.md`, deploy a worktree v paměti projektu. Tenhle soubor
  říká **proč a kam**.
- *(ověřeno)* = zjištěno z repozitáře k datu revize; *(odhad)* / *(návrh)* = hypotéza.

## 1. Dlouhodobá vize

Když český učitel, lektor nebo školitel chce, aby se zapojila celá třída nebo sál, otevře
Hlasuju.cz — protože to funguje hned, bez registrace a bez vysvětlování účastníkům, česky
a na školní Wi-Fi.

## 2. Poslání

Dát každému, kdo učí nebo prezentuje, nejjednodušší způsob, jak během minuty zjistit, co si
lidé myslí a co pochopili — a tím udělat výuku a školení živější.

## 3. Cílová skupina

1. **Učitelé ZŠ a SŠ** — ověření porozumění na konci hodiny, hlasování třídy.
2. **Lektoři a školitelé** (firemní vzdělávání, konference, odborné semináře — např. PaRaKo 2026
   *(ověřeno: `/reference/parako-2026`)*).
3. Vysokoškolští pedagogové, moderátoři akcí, spolky.
4. Weby a redakce, které vkládají ankety (`/ankety`, embed) *(ověřeno)* — vedlejší kanál.

## 4. Skutečná hodnota pro uživatele

- Hlasování za pár sekund bez registrace; účastník jen zadá kód nebo načte QR *(ověřeno)*.
- Promítání s ovládáním z prezentéru, obrázky u otázek, odkaz po ukončení *(ověřeno)*.
- Funguje i pro stovky lidí za jednou IP (limity laděné na školy) *(ověřeno)*.
- Česky, bez reklam v hlasování, data v EU *(ověřit, kde běží Neon region)*.

## 5. Odlišnost od konkurence

- Kahoot, Mentimeter, Slido: silné, ale anglické, s registrací, freemium limity a cenou
  v dolarech. Hlasuju.cz má srovnávací stránky `/alternativa-kahoot|mentimeter|slido` *(ověřeno)*.
- Odlišnost není ve funkcích, ale v **jednoduchosti a místním kontextu**: česky, bez účtu,
  bez limitu účastníků v základu, vstřícné ke školám.

## 6. Důvod k opakovaným návštěvám

- Učitel používá nástroj každý týden → potřebuje **znovu použít své otázky** (uložit sadu,
  zkopírovat minulé hlasování). Dnes hlasování po 30 dnech vyprší *(ověřeno)*; zda existuje
  kopie/šablona, ověřit před návrhem.
- Rychlý vstup z mobilu i PC — instalace jako aplikace (PWA) *(ověřeno, v master)*.

## 7. Důvod k doporučení ostatním

- Účastníci každé prezentace vidí značku a adresu na plátně — každé použití je ukázka.
- Učitelé si nástroje předávají ve sborovně a ve skupinách na sociálních sítích; konkrétní
  případová studie („jak to použít v hodině chemie“) se sdílí lépe než seznam funkcí.

## 8. Zapamatovatelné vlastnosti značky

- Jméno = sloveso v první osobě: „hlasuju“.
- Šestimístný kód a QR na plátně.
- Claim „Hlasování, které zapojí každého.“ *(ověřeno na homepage)*.

## 9. Udržitelný model monetizace

Dnes *(ověřeno)*: zdarma, jednorázová žádost o dobrovolný příspěvek v přístupovém e-mailu
(QR Platba), krátkodobě reklamní kampaň na titulce.

Kam *(návrh k ověření rozhovory, ne k implementaci naslepo)*:
- **Základ navždy zdarma** pro jednotlivé učitele — to je motor šíření.
- **Licence pro školu / organizaci** (fakturou, roční): uložené sady otázek, export výsledků,
  vlastní logo na promítání, delší platnost, podpora. Školy platí fakturou, ne kartou.
- **Školitelé a konference**: jednorázová „akce“ s brandingem a exportem.
- Reklama v hlasování nikdy — rozbíjí důvěru i soustředění třídy.

## 10. Měřitelné ukazatele úspěchu *(návrh — baseline doplnit z DB)*

| Ukazatel | Proč |
|---|---|
| Hlasování vytvořená za týden (živá vs. ankety) | používání |
| Podíl moderátorů, kteří vytvoří 2+ hlasování za 30 dní | opakované použití = standard |
| Medián účastníků na hlasování | dosah ve třídě |
| Počet škol/organizací s placenou licencí | obchodní model |
| Počet zveřejněných případových studií | doporučitelnost |

## 11. Ambiciózní cílový stav 2031

- Hlasuju.cz používá pravidelně několik tisíc učitelů a lektorů *(odhad cíle)*; když se ve
  sborovně řekne „dáme hlasování“, myslí se tím Hlasuju.
- Stovky škol a organizací s ročními licencemi pokrývají provoz i rozvoj.
- Knihovna případových studií a hotových sad otázek pro předměty a školení.

## 12. Tři nejbližší strategické příležitosti

**A. Pět rozhovorů s učiteli a lektory** — zjistit, jak nástroj skutečně používají, co jim
chybí a zda by škola zaplatila. Nic nestavět, dokud to nevíme. Z rozhovorů 1–2 případové studie
vedle PaRaKo 2026.
Kritéria: užitečnost 4 · nenahraditelnost 3 · zapamatovatelnost 3 · doporučitelnost 4 ·
postavení 5 · ekonomický přínos vysoký (ověří model) · náročnost nízká.

**B. Opakované použití bez účtu** — „Použít znovu“ (kopie hlasování přes moderátorský odkaz)
a/nebo uložená sada otázek. Hlavní předpoklad, aby se z jednorázového nástroje stal týdenní.
Před návrhem ověřit, co už existuje.
Kritéria: 5 · 3 · 5 · 4 · 5 · střední · náročnost střední.

**C. Stránka „Pro školy“** — jak začít v hodině za 2 minuty, 3 hotové příklady podle předmětu,
co s daty (GDPR, žádné účty žáků), kontakt pro školní licenci. Bez nové funkcionality.
Kritéria: 4 · 3 · 4 · 5 · 5 · střední · náročnost nízká.

## 13. Co není prioritou

- Herní mechaniky à la Kahoot (body, žebříčky, hudba) — jiný produkt.
- WebSockets a real-time infrastruktura (polling stačí *(ověřeno)*).
- Účty účastníků, LMS integrace, AI generování otázek — až po ověření poptávky.
- Další SEO srovnávací stránky.

## 14. Návrh veřejných textů *(NESCHVÁLENO — nenasazovat bez souhlasu)*

- **Homepage, pod claimem:** „Chceme, aby se Hlasuju.cz stalo samozřejmým nástrojem českých
  škol, lektorů a školitelů. Hlasování vytvoříte za pár sekund, účastníci nepotřebují účet
  a výsledky promítnete hned.“
- **Patička:** „Hlasuju.cz — jednoduché živé hlasování pro výuku a školení. Česky, bez registrace.“
- **Reference (úvod):** „Ukázky, jak Hlasuju.cz používají učitelé, lektoři a pořadatelé akcí.
  Máte vlastní zkušenost? Napište nám — rádi ji zveřejníme.“

## Poznámka k repozitáři

`VISION.md` je ve větvi `master` (worktree `hlasuju-cz-podpora`). Pracovní worktree
`hlasuju-cz` (větev `semafor`) obsahuje necommitnutou práci a netrackovaný `CLAUDE.md` —
odkaz na tento soubor do něj doplnit až při commitu té práce.

## Pět kritérií rozvoje (platí pro celé portfolio)

1. **Užitečnost** — řešíme skutečný problém?
2. **Nenahraditelnost** — nabízíme něco, co uživatel jinde obtížně získá?
3. **Zapamatovatelnost** — vzpomene si na nás za měsíc?
4. **Doporučitelnost** — bude mít důvod nás doporučit?
5. **Postavení na trhu** — přibližuje nás to k vizi výše?

Doplňkově: ekonomický přínos a náročnost realizace. Hodnoť 1–5 a jednou větou zdůvodni.
