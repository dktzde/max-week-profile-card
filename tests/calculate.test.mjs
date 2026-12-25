// EXPERIMENTAL "Calculate setpoints": the calculation itself and the button. Made-up history.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DAYS, ENTITY, NOW, RF, WORK, assertAccepted, climate, loadCard, mount, plain, settle, short, slots } from "./card.mjs";

const page = loadCard();
const { parseDay, toHHMM } = page;
const flat = (day) => Object.fromEntries(DAYS.map((d) => [d, slots(day)]));
const inner = (day) => Object.fromEntries(DAYS.map((d) => [d, plain(parseDay(slots(day)))]));
const text = (day) => short(plain(day).map((s) => ({ temp: s.t, until: toHHMM(s.e) })));

// 15 days in which the room reaches 21 °C one hour after the switch at 06:00; `extra` = more reports
function history(extra = []) {
  const out = [];
  for (let k = 14; k >= 0; k--) {
    for (const [h, m, ist, soll] of [[0, 1, 17, 17], [6, 0, 17, 21], [6, 30, 19, 21], [7, 0, 21, 21], [22, 0, 21, 17], [22, 30, 19, 17]]) {
      const ts = new Date(2026, 0, 14 - k, h, m).getTime();
      if (ts <= NOW) out.push({ ts, ist, soll, prog: inner(WORK), mode: "auto", preset: "none" });
    }
  }
  return [...out, ...extra].sort((a, b) => a.ts - b.ts);
}
const calculate = (options = {}) => page.computeProposal({ wish: inner(WORK), dev: inner(WORK), kessel: null, C: history(), V: [], now: NOW, learnDays: 14,
  gain: 0.8, maxShift: 180, maxK: 5, min: 5, max: 30.5, forbidden: [], step: 5, maxPoints: 13, ...options });

describe("simple calculation", () => {
  test("without history the programme stays as it is", () => {
    const r = calculate({ C: [] });
    for (const d of DAYS) assert.equal(text(r.prog[d]), WORK, d);
    assert.match(r.hints.monday[0], /too little data/);
  });
  test("one hour to heat up: switches earlier by 80 % of it, on the time grid", () => {
    const r = calculate();
    assert.equal(text(r.prog.monday), "17,05:10,21,22:00,17");
    assert.ok(r.hints.monday.some((h) => h.includes("switch 50 min earlier (05:10)")), r.hints.monday.join("\n"));
  });
  test("max_shift limits how early", () => assert.equal(text(calculate({ maxShift: 30 }).prog.monday), "17,05:35,21,22:00,17"));
  test("not before the boiler heats", () => {
    const r = calculate({ kessel: inner("0,05:40,20,23:00,0") });
    assert.equal(text(r.prog.monday), "17,05:40,21,22:00,17");
  });
  test("a manual change is listed once, also across a radio dropout", () => {
    const at = (h, m) => new Date(2026, 0, 13, h, m).getTime();
    const x = { ist: 21, soll: 23, prog: inner(WORK), mode: "auto", preset: "none" };
    const r = calculate({ C: history([{ ts: at(12, 0), ...x }, { ts: at(13, 0), ...x, ist: null, soll: null, mode: "unavailable" }, { ts: at(13, 5), ...x }]) });
    const hand = r.hints.tuesday.filter((h) => h.startsWith("✋"));
    assert.equal(hand.length, 1);
    assert.match(hand[0], /1× set by hand to 23 °C \(Tue 01\/13 12:00 → 23 °C\) – wish too low here\?/);
  });
});

describe("room model", () => {
  // well insulated room, valve opens with the difference setpoint − actual
  const model = { a: [0.05, 0.05, 0.05, 0.05, 0.05, 0.05], b: 0.05, q: [0, 0, 0, 0, 0, 0], gam: 0, tau: 60, g: [0, 0, 0, 0, 0, 0, 10, 30, 50, 80, 100, 100],
    vl: { wd: Array(96).fill(50), we: Array(96).fill(50) }, ta: { wd: Array(96).fill(5), we: Array(96).fill(5) }, t0: { wd: 17, we: 17 }, kMax: 0 };
  test("the simulated room warms up while heating and cools down without", () => {
    const heating = page.simulateDay(model, "monday", plain(parseDay(slots("21"))), null, 17);
    assert.equal(heating.length, 288);
    assert.ok(heating.at(-1).T > 19);
    const off = page.simulateDay(model, "monday", plain(parseDay(slots("5"))), null, 17);
    assert.ok(off.at(-1).T < 17 && off.every((p) => p.heat === 0));
  });
  test("being too cold costs more than heating", () => {
    const wish = plain(parseDay(slots("21")));
    const cost = (T, heat) => page.dayCost([{ m: 600, T, heat }], wish);
    assert.ok(cost(19, 0) > cost(21, 5) && cost(21, 5) > cost(21, 0));
    assert.ok(cost(23, 1) > cost(21, 1), "heating above the wish");
    assert.equal(cost(23, 0), 0, "warm without heating costs nothing");
  });
  test("the proposal follows the limits of the thermostat and leaves out blocked temperatures", () => {
    const r = page.modelProposal({ wish: inner(WORK), dev: inner(WORK), kessel: null, model, days: ["monday"], gain: 0.8, maxShift: 60, maxK: 2, min: 5, max: 22,
      forbidden: [[10, 16.5]], step: 5, maxPoints: 13 });
    const day = slots(text(r.prog.monday));
    assertAccepted(day);
    for (const s of day) assert.ok(s.temp <= 22 && !(s.temp >= 10 && s.temp <= 16.5), `${s.temp} °C`);
    assert.ok(plain(r.prog.monday)[0].e < 360, "heats up before the wish begins");
  });
  test("too little data: no model", () => {
    const r = page.fitRoomModel({ C: history().slice(0, 10), V: [], VL: [], TA: [], kessel: null, now: NOW, learnDays: 14 });
    assert.equal(r.ok, false);
  });
  test("enough data: the model follows the room it was fitted to", () => {
    // ten days of a made-up room: flow 50 °C, outside 5 °C, the valve opens with the difference setpoint − actual
    const C = [], V = [], start = new Date(2026, 0, 4).getTime();
    let ist = 17;
    for (let ts = start, i = 0; ts <= NOW; ts += 300000, i++) {
      const hour = new Date(ts).getHours(), soll = hour >= 6 && hour < 22 ? 21 : 17, v = Math.max(0, Math.min(100, (soll - ist) * 50));
      if (i % 6 === 0) { C.push({ ts, ist: Math.round(ist * 10) / 10, soll, prog: inner(WORK), mode: "auto", preset: "none" }); V.push({ ts, v }); }
      ist += (0.1 * v / 100 * (50 - ist) - 0.05 * (ist - 5)) / 12;
    }
    const r = page.fitRoomModel({ C, V, VL: [{ ts: start, v: 50 }], TA: [{ ts: start, v: 5 }], kessel: null, now: NOW, learnDays: 14 });
    assert.equal(r.ok, true);
    assert.ok(r.b > 0 && r.mae < 0.5, `loss ${r.b}, mean deviation ${r.mae} K`);
    const warm = page.simulateDay(r, "monday", plain(parseDay(slots("21"))), null, 17).at(-1).T, cold = page.simulateDay(r, "monday", plain(parseDay(slots("5"))), null, 17).at(-1).T;
    assert.ok(warm > 19 && cold < 17, `heating ${warm} °C, off ${cold} °C`);
  });
  test("equations: solution, no solution, never negative", () => {
    assert.deepEqual(plain(page.solveLinear([[0, 2], [4, 0]], [6, 8])), [2, 3]);
    assert.equal(page.solveLinear([[1, 1], [2, 2]], [1, 2]), null);
    const th = plain(page.nnls([[1, 0], [0, 1], [1, 1]], [2, -1, 1], [0, 0]));
    assert.ok(th.every((v) => v >= 0) && Math.abs(th[0] - 1.5) < 1e-9, String(th));
  });
  test("phase of the boiler: off, day, eco", () => {
    const boiler = inner("0,05:00,20,22:00,15"), max = page.kesselMax(boiler);
    assert.deepEqual([60, 600, 1400].map((m) => page.kesselPhase(boiler, max, "monday", m)), [-1, 0, 1]);
  });
});

test("the button shows a proposal for the days of the group and sends nothing", async () => {
  const WISH = "sensor.test_wish";
  const reports = history().map((x) => ({ s: x.mode, lu: x.ts / 1000, a: { current_temperature: x.ist, temperature: x.soll, preset_mode: x.preset, programme: flat(WORK) } }));
  const ui = mount({ config: { wish_script: "script.test_wish", wish_entity: WISH }, onHistory: () => ({ [ENTITY]: reports }),
    states: { [ENTITY]: climate(flat(WORK)), [WISH]: { state: "ok", attributes: { wunsch: { [RF]: flat(WORK) } } } } });
  ui.press('[data-act="calc"]'); await settle();
  assert.equal(ui.text(".msg"), "Proposal for Mon Tue Wed Thu Fri (yellow, not sent yet) – check it, then Send");
  assert.equal(ui.draft("monday"), "17,05:10,21,22:00,17");
  assert.equal(ui.draft("sunday"), WORK);
  assert.ok(ui.shown(".hints") && ui.sendable());
  assert.deepEqual(ui.calls, []);
  ui.discard();
  assert.equal(ui.draft("monday"), WORK);
  assert.ok(!ui.shown(".hints"));
});

test("a thermostat without a programme: the proposal from the saved wish is a draft and can be sent", async () => {
  const WISH = "sensor.test_wish";
  const states = { [ENTITY]: climate(), [WISH]: { state: "ok", attributes: { wunsch: { [RF]: flat(WORK) } } } };
  const ui = mount({ config: { wish_script: "script.test_wish", wish_entity: WISH }, onHistory: () => ({}), states });
  ui.press('[data-mode="wun"]'); ui.press('[data-act="calc"]'); await settle();
  assert.equal(ui.text(".msg"), "Proposal for Mon Tue Wed Thu Fri (yellow, not sent yet) – check it, then Send");
  assert.equal(ui.sendLabel(), "Send (Mon Tue Wed Thu Fri)");
  ui.discard();
  assert.ok(ui.shown('[data-act="start"]'));
  ui.press('[data-mode="wun"]');
  assert.equal(ui.draft("sunday"), WORK, "the saved wish stays");
  ui.press('[data-act="calc"]'); await settle();
  await ui.send();
  assert.deepEqual(ui.calls.map((c) => c.data.value), Array(5).fill(WORK));
});

test("a day without a wish and without a programme stays missing, no thermostat gets an empty one", async () => {
  const WISH = "sensor.test_wish", SECOND = "climate.test_second";
  const { wednesday, ...rest } = flat(WORK);
  const ui = mount({ config: { wish_script: "script.test_wish", wish_entity: WISH, sync_entities: [SECOND] }, onHistory: () => ({}),
    states: { [ENTITY]: climate(rest), [SECOND]: climate(flat(WORK), { device_rf_address: "00BB22" }), [WISH]: { state: "ok", attributes: { wunsch: { [RF]: rest } } } } });
  ui.press('[data-act="calc"]'); await settle();
  assert.equal(ui.text(".msg"), "No difference to the thermostat programme");
  assert.ok(!ui.sendable());
});
