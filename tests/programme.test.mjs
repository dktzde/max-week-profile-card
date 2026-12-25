// Reading and writing the week programme, times, temperatures.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DAYS, loadCard, plain, week } from "./card.mjs";

const page = loadCard();
const { parseDay, parseProgramme, normalize, toMin, toHHMM, fmtT, textsOf, esc } = page;

describe("reading the attribute programme", () => {
  test("temperature/until pairs become temperature/end in minutes", () => {
    assert.deepEqual(plain(parseDay([{ temp: 17, until: "06:05" }, { temp: 21.5, until: "24:00" }])), [{ t: 17, e: 365 }, { t: 21.5, e: 1440 }]);
  });
  test("numbers sent as text are accepted", () => {
    assert.deepEqual(plain(parseDay([{ temp: "19.5", until: "24:00" }])), [{ t: 19.5, e: 1440 }]);
  });
  test("object and JSON text give the same programme, all seven days in order", () => {
    const p = plain(parseProgramme(week()));
    assert.deepEqual(Object.keys(p), DAYS);
    assert.deepEqual(plain(parseProgramme(JSON.stringify(week()))), p);
  });
  for (const [name, value] of Object.entries({
    missing: undefined, null: null, "a number": 5, "empty text": "", "broken JSON": "{\"monday\":", "an empty object": {}, "only unknown days": { someday: [{ temp: 20, until: "24:00" }] },
  })) test(`no programme: ${name}`, () => assert.equal(parseProgramme(value), null));
  for (const [name, value] of Object.entries({
    "no list": "17", "empty list": [], "temperature is no number": [{ temp: "warm", until: "24:00" }], "time missing": [{ temp: 20 }], "time is no time": [{ temp: 20, until: "noon" }],
  })) test(`a damaged day is left out, the others stay: ${name}`, () => {
    assert.deepEqual(Object.keys(plain(parseProgramme({ ...week(), tuesday: value }))), DAYS.filter((d) => d !== "tuesday"));
  });
});

describe("normalize", () => {
  const n = (day) => plain(normalize(day));
  test("equal neighbours become one section", () => {
    assert.deepEqual(n([{ t: 17, e: 360 }, { t: 17, e: 480 }, { t: 21, e: 1320 }, { t: 21, e: 1380 }, { t: 17, e: 1440 }]), [{ t: 17, e: 480 }, { t: 21, e: 1380 }, { t: 17, e: 1440 }]);
  });
  test("sections without length are dropped, their neighbours merge", () => {
    assert.deepEqual(n([{ t: 17, e: 360 }, { t: 21, e: 360 }, { t: 17, e: 1440 }]), [{ t: 17, e: 1440 }]);
  });
  test("a section that ends before the previous one is dropped", () => {
    assert.deepEqual(n([{ t: 17, e: 600 }, { t: 21, e: 480 }, { t: 18, e: 1440 }]), [{ t: 17, e: 600 }, { t: 18, e: 1440 }]);
  });
  test("the last section always ends at 24:00", () => assert.deepEqual(n([{ t: 17, e: 360 }, { t: 21, e: 1435 }]), [{ t: 17, e: 360 }, { t: 21, e: 1440 }]));
  test("an empty day stays empty", () => assert.deepEqual(n([]), []));
  test("the given day is not changed", () => {
    const day = [{ t: 17, e: 360 }, { t: 17, e: 1400 }];
    normalize(day);
    assert.deepEqual(day, [{ t: 17, e: 360 }, { t: 17, e: 1400 }]);
  });
});

describe("times, temperatures, text", () => {
  test("every 5-minute step from 00:00 to 24:00 survives writing and reading", () => {
    for (let m = 0; m <= 1440; m += 5) {
      assert.match(toHHMM(m), /^\d\d:\d\d$/);
      assert.equal(toMin(toHHMM(m)), m);
    }
    assert.equal(toHHMM(1440), "24:00");
    assert.equal(toHHMM(65), "01:05");
  });
  test("temperatures use the decimal sign of the language", () => {
    const both = (lang) => [21, 21.5].map((v) => fmtT(v, textsOf(lang)));
    assert.deepEqual(both("de"), ["21", "21,5"]);
    assert.deepEqual(both("en"), ["21", "21.5"]);
  });
  test("text from the configuration is escaped", () => assert.equal(esc(`<b title="x">'&`), "&lt;b title=&quot;x&quot;&gt;&#39;&amp;"));
});
