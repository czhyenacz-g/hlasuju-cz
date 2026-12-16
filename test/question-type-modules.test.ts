import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatAnswer, parseAnswer } from "../lib/polls/question-types/answers.ts";
import { describeSettings } from "../lib/polls/question-types/describe.ts";
import { computeHeatmap, heatmapPixels, heatmapSize } from "../lib/polls/question-types/heatmap.ts";
import { dropIndex, moveItem, shuffle } from "../lib/polls/question-types/ordering.ts";
import { nudgePin, pinStyle, toPinPoint } from "../lib/polls/question-types/pins.ts";
import { buildResults, computeNumeric, computeRanking, EMPTY_TALLY, leadingOptionIds, percentOf } from "../lib/polls/question-types/results.ts";
import { sameSettings, validateSettings } from "../lib/polls/question-types/settings.ts";
import type { QuestionSettings, QuestionType } from "../lib/polls/types.ts";
import { csvCell } from "../lib/csv.ts";

const options = [1, 2, 3, 4].map((id) => ({ id, text: `O${id}` }));
const parse = (questionType: QuestionType, settings: QuestionSettings | null, raw: unknown) => parseAnswer({ questionType, settings, options }, raw);

/** Jednotlivá pořadí → počty umístění, jak je vrací databáze. */
function placements(orders: number[][]) {
  return orders.flatMap((order) => order.map((optionId, index) => ({ optionId, place: index + 1, count: 1 })));
}

describe("řazení — metoda Borda", () => {
  test("body N−1 … 0, průměrné umístění, první místa a rozložení", () => {
    const rows = computeRanking(options.slice(0, 3), placements([[1, 2, 3], [1, 3, 2], [2, 1, 3]]));
    assert.deepEqual(rows.map((r) => [r.optionId, r.points, r.rank, r.firstPlaces]), [[1, 5, 1, 2], [2, 3, 2, 1], [3, 1, 3, 0]]);
    assert.deepEqual(rows[0].placements, [2, 1, 0]);
    assert.equal(rows[0].averagePlace, 4 / 3);
    // Součet bodů = respondenti × N(N−1)/2.
    assert.equal(rows.reduce((sum, r) => sum + r.points, 0), 3 * 3);
  });

  test("shodné body = shodné umístění a další místo se přeskočí (1, 2, 2, 4)", () => {
    const rows = computeRanking(options, placements([[1, 2, 3, 4], [1, 3, 2, 4]]));
    assert.deepEqual(rows.map((r) => r.rank), [1, 2, 2, 4]);
    assert.deepEqual(rows.map((r) => r.tied), [false, true, true, false]);
    // Ve shodě rozhoduje pořadí zadané autorem, ne náhoda.
    assert.deepEqual(rows.map((r) => r.optionId), [1, 2, 3, 4]);
  });

  test("bez odpovědí: nuly, žádné průměrné umístění", () => {
    const rows = computeRanking(options, []);
    assert.ok(rows.every((r) => r.points === 0 && r.averagePlace === null && r.rank === 1));
  });
});

describe("hvězdičky a škála", () => {
  test("průměr a medián — lichý i sudý počet, prázdné hodnoty v rozložení", () => {
    const odd = computeNumeric([{ value: 5, count: 2 }, { value: 1, count: 1 }], 1, 5);
    assert.equal(odd.average, 11 / 3);
    assert.equal(odd.median, 5);
    assert.deepEqual(odd.distribution.map((d) => d.count), [1, 0, 0, 0, 2]);
    assert.equal(computeNumeric([{ value: 2, count: 1 }, { value: 5, count: 1 }], 1, 5).median, 3.5);
    assert.equal(computeNumeric([{ value: 0, count: 3 }, { value: 10, count: 1 }], 0, 10).median, 0);
  });

  test("škála od nuly má 11 hodnot a nula se počítá", () => {
    const result = computeNumeric([{ value: 0, count: 1 }, { value: 10, count: 1 }], 0, 10);
    assert.equal(result.distribution.length, 11);
    assert.equal(result.average, 5);
    assert.deepEqual(computeNumeric([], 0, 10), { average: null, median: null, distribution: result.distribution.map((d) => ({ ...d, count: 0 })) });
  });
});

describe("možnosti", () => {
  test("procenta z respondentů můžou v součtu přesáhnout 100 %", () => {
    const percents = [3, 2, 2].map((votes) => percentOf(votes, 3));
    assert.deepEqual(percents, [100, 67, 67]);
    assert.equal(percentOf(0, 0), 0);
    const result = buildResults({ questionType: "multiple", settings: null }, [3, 2, 2].map((votes, id) => ({ id, text: "", votes })), EMPTY_TALLY);
    assert.deepEqual(result, { type: "multiple", selections: 7 });
  });

  test("nejúspěšnější možnost: shoda ano, všechny stejné nebo bez hlasů ne", () => {
    const of = (...votes: number[]) => leadingOptionIds(votes.map((count, id) => ({ id, votes: count })));
    assert.deepEqual(of(1, 4, 2), [1]);
    assert.deepEqual(of(4, 4, 2), [0, 1]);
    assert.deepEqual(of(2, 2), []);
    assert.deepEqual(of(0, 0), []);
  });
});

describe("ověření odpovědi (klient i server)", () => {
  test("více možností: min, max, duplicity a cizí odpověď", () => {
    const settings = { minSelections: 2, maxSelections: 3 };
    assert.ok(parse("multiple", settings, { optionIds: [1, 2] }).ok);
    for (const optionIds of [[1], [1, 2, 3, 4], [1, 1], [1, 99], "12", null, [1, "2"]]) assert.equal(parse("multiple", settings, { optionIds }).ok, false, JSON.stringify(optionIds));
  });

  test("řazení: všechny možnosti právě jednou", () => {
    assert.ok(parse("ranking", null, { optionIds: [4, 2, 1, 3] }).ok);
    for (const optionIds of [[4, 2, 1], [4, 2, 1, 1], [], [4, 2, 1, 5]]) assert.equal(parse("ranking", null, { optionIds }).ok, false);
  });

  test("otevřená: znění, odstavce a HTML beze změny, příliš dlouhá se odmítne (nezkrátí)", () => {
    const text = "První odstavec\n\n  <b>druhý</b> & 'třetí'\tkonec 🙂";
    assert.deepEqual(parse("open", null, { text: `  ${text.replace(/\n/g, "\r\n")}\u0000 ` }), { ok: true, answer: { text } });
    assert.equal(parse("open", { maxLength: 5 }, { text: "123456" }).ok, false);
    assert.ok(parse("open", { maxLength: 5 }, { text: "12345" }).ok);
    for (const raw of ["", " \n ", 5, null]) assert.equal(parse("open", null, { text: raw }).ok, false);
  });

  test("hvězdičky 1–5 a škála podle nastavení, jen celá čísla", () => {
    for (const value of [1, 5]) assert.ok(parse("rating", null, { value }).ok);
    for (const value of [0, 6, 2.5, "3", null, Number.NaN]) assert.equal(parse("rating", null, { value }).ok, false);
    assert.ok(parse("scale", { scaleMin: 0, scaleMax: 10 }, { value: 0 }).ok);
    assert.equal(parse("scale", { scaleMin: 1, scaleMax: 5 }, { value: 0 }).ok, false);
    assert.equal(parse("scale", { scaleMin: 1, scaleMax: 5 }, { value: 6 }).ok, false);
  });

  test("body: rozsah 0–1, počet a tvar", () => {
    assert.deepEqual(parse("pin_on_image", null, { points: [{ x: 0, y: 1, jmeno: "x" }] }), { ok: true, answer: { points: [{ x: 0, y: 1 }] } });
    for (const point of [{ x: -0.01, y: 0 }, { x: 0, y: 1.01 }, { x: "0.5", y: 0 }, { x: Number.NaN, y: 0 }, { x: Infinity, y: 0 }, { x: 0.5 }, null, 5]) {
      assert.equal(parse("pin_on_image", null, { points: [point] }).ok, false, JSON.stringify(point));
    }
    const point = { x: 0.5, y: 0.5 };
    assert.equal(parse("pin_on_image", null, { points: [] }).ok, false);
    assert.equal(parse("pin_on_image", null, { points: [point, point] }).ok, false);
    assert.ok(parse("pin_on_image", { maxPoints: 2 }, { points: [point, point] }).ok);
  });

  test("odpověď jiného typu se odmítne", () => {
    assert.equal(parse("rating", null, { optionId: 1 }).ok, false);
    assert.equal(parse("single", null, { optionIds: [1] }).ok, false);
    assert.equal(parse("open", null, null).ok, false);
  });

  test("text odpovědi do tabulky a CSV", () => {
    const text = (id: number) => `O${id}`;
    assert.equal(formatAnswer("multiple", { optionIds: [1, 3] }, text), "O1 | O3");
    assert.equal(formatAnswer("ranking", { optionIds: [3, 1] }, text), "1. O3 | 2. O1");
    assert.equal(formatAnswer("pin_on_image", { points: [{ x: 0.25, y: 0.5 }] }, text), "[0,25; 0,5]");
  });
});

describe("nastavení typu", () => {
  test("neplatné rozsahy se odmítnou, cizí pole zahodí", () => {
    assert.equal(validateSettings("multiple", { minSelections: 3, maxSelections: 2 }, 4).ok, false);
    assert.equal(validateSettings("multiple", { maxSelections: 5 }, 4).ok, false);
    assert.equal(validateSettings("open", { maxLength: 2001 }, 0).ok, false);
    assert.equal(validateSettings("scale", { scaleMin: 2 }, 0).ok, false);
    assert.equal(validateSettings("scale", { scaleMax: 11 }, 0).ok, false);
    assert.equal(validateSettings("scale", { minLabel: "x".repeat(61) }, 0).ok, false);
    assert.equal(validateSettings("pin_on_image", { maxPoints: 11 }, 0).ok, false);
    assert.equal(validateSettings("open", "ahoj", 0).ok, false);
    assert.deepEqual(validateSettings("open", { maxLength: 100, maxPoints: 3, zlo: 1 }, 0), { ok: true, value: { maxLength: 100 } });
    assert.deepEqual(validateSettings("single", { maxLength: 100 }, 3), { ok: true, value: null });
  });

  test("porovnání nezávisí na pořadí klíčů ani vynechaných výchozích hodnotách", () => {
    assert.ok(sameSettings("scale", 0, { scaleMax: 10, scaleMin: 0 }, { scaleMin: 0, scaleMax: 10, minLabel: "" }));
    assert.ok(!sameSettings("scale", 0, { scaleMax: 10 }, { scaleMax: 5 }));
  });

  test("čeština v pokynech", () => {
    assert.equal(describeSettings("multiple", { minSelections: 2, maxSelections: 2 }, 4), "Vyberte přesně 2 možnosti.");
    assert.equal(describeSettings("multiple", { minSelections: 1, maxSelections: 5 }, 6), "Vyberte 1–5 možností.");
    assert.equal(describeSettings("pin_on_image", { maxPoints: 3 }, 0), "Označte v obrázku až 3 místa.");
  });
});

describe("pořadí při přetahování", () => {
  test("přesun a místo dopadu", () => {
    assert.deepEqual(moveItem([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
    assert.deepEqual(moveItem([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
    const centers = [30, 100, 170, 240];
    assert.equal(dropIndex(centers, 0, 0), 0);
    assert.equal(dropIndex(centers, 0, 75), 1);
    assert.equal(dropIndex(centers, 0, 1000), 3);
    assert.equal(dropIndex(centers, 3, -1000), 0);
    assert.equal(dropIndex(centers, 2, -75), 1);
  });

  test("zamíchání zachová všechny položky a nemění vstup", () => {
    const input = [1, 2, 3, 4, 5];
    assert.deepEqual(shuffle(input).sort(), input);
    assert.deepEqual(input, [1, 2, 3, 4, 5]);
    assert.deepEqual(shuffle([1, 2, 3], () => 0), [2, 3, 1]);
  });
});

describe("bod v obrázku — souřadnice a teplotní mapa", () => {
  test("stejné místo obrázku dá stejné souřadnice při každé velikosti i posunu", () => {
    for (const box of [{ left: 0, top: 0, width: 320, height: 180 }, { left: 13, top: -240, width: 1600, height: 900 }, { left: 5.5, top: 80, width: 411.4, height: 231.4 }]) {
      const point = toPinPoint(box.left + box.width * 0.3, box.top + box.height * 0.8, box);
      assert.ok(Math.abs(point.x - 0.3) < 1e-9 && Math.abs(point.y - 0.8) < 1e-9);
    }
    assert.deepEqual(toPinPoint(-50, 5000, { left: 0, top: 0, width: 100, height: 100 }), { x: 0, y: 1 });
    assert.deepEqual(pinStyle({ x: 0.25, y: 1 }), { left: "25%", top: "100%" });
    assert.deepEqual(nudgePin({ x: 0.995, y: 0 }, 0.01, -0.01), { x: 1, y: 0 });
  });

  test("mřížka drží poměr stran a maximum leží v místě shluku", () => {
    assert.deepEqual(heatmapSize(2), { width: 320, height: 160 });
    assert.deepEqual(heatmapSize(0.5), { width: 160, height: 320 });
    const { width, height } = heatmapSize(2);
    const grid = computeHeatmap([{ x: 0.25, y: 0.5 }, { x: 0.25, y: 0.5 }, { x: 0.9, y: 0.1 }], width, height);
    const max = grid.indexOf(Math.max(...grid));
    assert.ok(Math.abs((max % width) / width - 0.25) < 0.01);
    assert.ok(Math.abs(Math.floor(max / width) / height - 0.5) < 0.01);
    const pixels = heatmapPixels(grid);
    assert.equal(pixels.length, width * height * 4);
    assert.equal(pixels[3], 0);
    assert.ok(computeHeatmap([], 10, 10).every((value) => value === 0));
  });
});

describe("CSV buňky", () => {
  test("vzorce se uvodí i za mezerou či tabulátorem, záporná čísla ne", () => {
    assert.equal(csvCell("=1+1"), "'=1+1");
    assert.equal(csvCell("  @SUM(A1)"), "'  @SUM(A1)");
    assert.equal(csvCell("\tx"), "'\tx");
    assert.equal(csvCell(-5), "-5");
    assert.equal(csvCell('a;"b"\nc'), '"a;""b""\nc"');
  });
});
