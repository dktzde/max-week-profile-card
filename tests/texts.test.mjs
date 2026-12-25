// Texts in all languages, version, files for HACS.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { loadCard } from "./card.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const { I18N, VERSION, DAYS, GROUPS } = loadCard();
const source = read("max-week-profile-card.js");

// "key", "key.sub" → type (functions with their number of parameters, lists with their length)
const shape = (o) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => {
  if (Array.isArray(v)) return [[k, `list of ${v.length}`]];
  if (v && typeof v === "object") return Object.entries(shape(v)).map(([s, t]) => [`${k}.${s}`, t]);
  return [[k, typeof v === "function" ? `function(${v.length})` : typeof v]];
}));

describe("texts", () => {
  test("English and German exist", () => assert.deepEqual(Object.keys(I18N).sort(), ["de", "en"]));
  for (const lang of Object.keys(I18N)) {
    test(`${lang}: same keys, kinds and parameters as English`, () => assert.deepEqual(shape(I18N[lang]), shape(I18N.en)));
    test(`${lang}: every day and group has a name, no text is empty`, () => {
      assert.deepEqual(Object.keys(I18N[lang].days), [...DAYS]);
      assert.deepEqual(Object.keys(I18N[lang].groups), Object.keys(GROUPS));
      for (const [k, v] of Object.entries(I18N[lang])) if (typeof v === "string") assert.ok(v.trim(), k);
    });
    test(`${lang}: no text contains "undefined"`, () => {
      for (const [k, v] of Object.entries(I18N[lang])) if (typeof v === "function" && k !== "date") assert.doesNotMatch(String(v(...Array(v.length).fill("1"))), /undefined|NaN/, k);
    });
  }
  test("every text used in the code exists", () => {
    const used = new Set([...source.matchAll(/(?<![\w.])(?:this\._t|L_|t)\.([a-zA-Z]+)/g)].map((m) => m[1]));
    // `t` is also the temperature of a section and a Date; these names are not texts
    for (const other of ["toFixed", "getMonth", "getDate", "getHours", "getMinutes", "getSeconds"]) used.delete(other);
    assert.ok(used.size > 60, `${used.size} texts found`);
    assert.deepEqual([...used].filter((k) => !(k in I18N.en)), []);
  });
});

describe("version and files", () => {
  test("VERSION is the newest version in the changelog", () => assert.equal(read("CHANGELOG.md").match(/^## (\S+)/m)[1], VERSION));
  test("every version in the changelog has its date", () => {
    const heads = [...read("CHANGELOG.md").matchAll(/^## (.+)\n(.*)$/gm)];
    assert.ok(heads.length > 1);
    for (const [, version, next] of heads) assert.match(next, /^<sub>\d{4}-\d\d-\d\d( to \d{4}-\d\d-\d\d)?<\/sub>$/, version);
  });
  test("hacs.json names the card file", () => assert.equal(JSON.parse(read("hacs.json")).filename, "max-week-profile-card.js"));
  test("every option in the README tables is read by the card, in both languages", () => {
    for (const file of ["README.md", "README.de.md"]) {
      const options = [...read(file).matchAll(/^\| (`[^|]+) \|/gm)].flatMap((m) => [...m[1].matchAll(/`(\w+)`/g)].map((x) => x[1]));
      assert.ok(options.length >= 10, `${file}: ${options.length} options found`);
      for (const o of options) assert.match(source, new RegExp(`(_config|\\bc)\\.${o}\\b`), `${file}: ${o}`);
    }
  });
});
