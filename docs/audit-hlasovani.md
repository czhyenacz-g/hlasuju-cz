# Pravidla odeslání a bodování, kontrola hlasů

Kam sáhnout, když si někdo stěžuje na body nebo na odeslanou odpověď.

## Odeslání odpovědi

- Výběr nic neposílá. Odesílá jen tlačítko „Odeslat odpověď“, u všech typů
  otázek, na telefonu, v anketě pro web i ve widgetu. Enter také neodesílá.
- Výjimka je Hlasovací semafor: každé klepnutí je hned nová reakce.
- Úspěch se hlásí až po potvrzení serveru. Při výpadku nebo po 15 s bez
  odpovědi zůstane výběr na obrazovce a jde ho odeslat znovu.
- Jeden účastník má u otázky jeden hlas (unikátní index v DB). Při opakovaném
  odeslání platí první uložená odpověď, server ji vrátí (`answer`,
  `duplicate`) a telefon ukáže ji.
- Po uzavření otázky se hlas nepřijme. Kdo odpověď neodeslal, uvidí
  „Na tuto otázku od vás nemáme odpověď“.

## Body

- Správně = body otázky, špatně nebo bez odpovědi = 0. Záporné body nejsou.
- Více možností, seřazení: jen přesně správná odpověď, žádné částečné body.
- Bonus za rychlost (když je zapnutý): první tři správné odpovědi
  +3/+2/+1 podle času přijetí na serveru. Dva lidé se stejnými odpověďmi
  proto mohou mít různý počet bodů.
- Žebříček počítá jen ukončené otázky **před** svým slajdem. Bez slajdu
  žebříčku se body nikde neukazují.
- Jmenovci mají číslo podle pořadí zadání jména, všude stejné.

## Kontrola uložených hlasů

```bash
DATABASE_URL=… npm run audit:votes
```

Jen čte (transakce READ ONLY), nic neopravuje. Vypíše počty problémů a ID
otázek: duplicity, neplatné odpovědi, hlasy mimo otevřenou otázku, nesedící
součty a body žebříčku přepočtené druhým způsobem. Návratový kód 1 = problém.

## Záznam v logu

Endpoint hlasu píše jeden řádek JSON na odeslání:

```json
{"event":"vote","outcome":"stored","questionId":12,"participant":"<hash>","ms":38}
```

`outcome`: `stored`, `duplicate` (stejná odpověď znovu),
`duplicate_different` (jiná odpověď, platí první), `rejected` a `error`
s `reason`. Bez odpovědi, jména a IP. U semaforu jen odmítnutí a chyby.

## Testy

`test/vote-audit.test.ts` (server: známé výsledky, 120 účastníků, shoda
výstupů) a `test/ui/voting.test.tsx` (`npm run test:ui`: výběr neodesílá,
výpadky spojení).
