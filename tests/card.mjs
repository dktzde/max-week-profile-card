// Loads the card into its own context with a small DOM, a fixed clock and a mocked Home Assistant.
// All entities and addresses are made up; nothing is sent anywhere.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { HTMLElement } from "./dom.mjs";

const FILE = new URL("../max-week-profile-card.js", import.meta.url);
const SCRIPT = new vm.Script(readFileSync(FILE, "utf8"), { filename: "max-week-profile-card.js" });
// internal names of the card used by the tests (top-level constants of a script are visible to later scripts)
const NAMES = ["VERSION", "DAYS", "GROUPS", "I18N", "HIST", "esc", "textsOf", "toMin", "toHHMM", "fmtT", "parseDay", "parseProgramme", "normalize",
  "computeProposal", "solveLinear", "nnls", "kesselPhase", "kesselMax", "simulateDay", "dayCost", "buildProg", "modelProposal", "fitRoomModel"];

export const ENTITY = "climate.test_room", RF = "00AA11";
export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export const WORKDAYS = DAYS.slice(0, 5), WEEKEND = DAYS.slice(5);
// Wednesday, 10:30 local time
export const NOW = new Date(2026, 0, 14, 10, 30).getTime();

// values from the card's context → plain values of this one (strict comparison also compares prototypes)
export const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// "17,06:00,21,22:00,17" (short form of max2mqtt) ↔ [{temp, until}] (attribute `programme`)
export function slots(short) {
  const p = short.split(","), out = [];
  for (let i = 0; i < p.length; i += 2) out.push({ temp: Number(p[i]), until: p[i + 1] ?? "24:00" });
  return out;
}
export const short = (list) => list.map((s, i) => (i < list.length - 1 ? `${s.temp},${s.until}` : `${s.temp}`)).join(",");
export const WORK = "17,06:00,21,22:00,17", FREE = "17,08:00,21,23:00,17";
export const week = (changes = {}) => Object.fromEntries(DAYS.map((d) => [d, slots(changes[d] ?? (WEEKEND.includes(d) ? FREE : WORK))]));

// the rules of max2mqtt: 1–13 points, 4.5–30.5 °C in steps of 0.5, rising times in steps of 5 min, the last one 24:00
export function assertAccepted(list) {
  assert.ok(list.length >= 1 && list.length <= 13, `${list.length} switching points`);
  let before = 0;
  list.forEach((s, i) => {
    assert.ok(Number.isInteger(s.temp * 2) && s.temp >= 4.5 && s.temp <= 30.5, `temperature ${s.temp}`);
    assert.match(s.until, /^\d\d:\d\d$/);
    const [h, m] = s.until.split(":").map(Number), at = h * 60 + m;
    assert.ok(m < 60 && at % 5 === 0 && at > before && at <= 1440, `time ${s.until}`);
    assert.equal(at === 1440, i === list.length - 1, "exactly the last point ends at 24:00");
    before = at;
  });
}

// by default every card is visible
class Visible { constructor(fn) { this.fn = fn; } observe() { this.fn([{ isIntersecting: true }]); } disconnect() {} }

export function loadCard({ now = NOW, IntersectionObserver = Visible } = {}) {
  const clock = { now, timers: [], next: 1 };
  const later = (every) => (fn, ms = 0) => { clock.timers.push({ id: clock.next, at: clock.now + ms, fn, every: every ? ms : 0 }); return clock.next++; };
  const clear = (id) => { clock.timers = clock.timers.filter((t) => t.id !== id); };
  clock.tick = (ms) => {
    const end = clock.now + ms;
    for (;;) {
      const t = clock.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!t) break;
      clock.now = Math.max(clock.now, t.at);
      if (t.every) t.at += t.every; else clear(t.id);
      t.fn();
    }
    clock.now = end;
  };
  class TestDate extends Date {
    constructor(...a) { super(...(a.length ? a : [clock.now])); }
    static now() { return clock.now; }
  }
  const elements = new Map(), store = new Map();
  const context = vm.createContext({
    HTMLElement, CustomEvent, IntersectionObserver, window: new EventTarget(), Date: TestDate, performance: { now: () => clock.now },
    customElements: { get: (n) => elements.get(n), define: (n, c) => elements.set(n, c) },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    setTimeout: later(false), setInterval: later(true), clearTimeout: clear, clearInterval: clear, console: { info() {} },
  });
  SCRIPT.runInContext(context);
  const lib = vm.runInContext(`({ ${NAMES.join(", ")} })`, context);
  return { ...lib, clock, store, window: context.window, Card: elements.get("max-week-profile-card") };
}

export const climate = (programme, attributes = {}) => ({
  state: "auto",
  attributes: { friendly_name: "Test Room", device_rf_address: RF, min_temp: 4.5, max_temp: 30.5, current_temperature: 20.3, ...(programme ? { programme } : {}), ...attributes },
});
export const unavailable = () => ({ state: "unavailable", attributes: { friendly_name: "Test Room" } });

// a card on a dashboard; `ui` does what a user does (it refuses to press a disabled button)
export function mount({ config = {}, programme = week(), attributes, states, language = "en", page = loadCard(), onCall, onHistory } = {}) {
  const card = new page.Card();
  const calls = [], requests = [];
  card.setConfig({ entity: ENTITY, ...config });
  let all = states ?? { [ENTITY]: climate(programme, attributes) };
  const root = () => card.shadowRoot;
  const one = (sel) => { const e = root().querySelector(sel); assert.ok(e, `${sel} is not shown`); return e; };
  const ui = {
    page, card, calls, requests, one,
    all: (sel) => root().querySelectorAll(sel),
    shown: (sel) => !!root().querySelector(sel),
    text: (sel) => one(sel).textContent.replace(/\s+/g, " ").trim(),
    // new states from Home Assistant (undefined removes an entity)
    update(changes = {}) {
      all = Object.fromEntries(Object.entries({ ...all, ...changes }).filter(([, v]) => v));
      card.hass = {
        states: all, language,
        callService: async (domain, service, data, target, notify, response) => {
          calls.push(plain({ domain, service, data, response }));
          return onCall ? onCall(ui, plain({ domain, service, data })) : undefined;
        },
        callWS: async (msg) => { requests.push(plain(msg)); return onHistory ? onHistory(plain(msg)) : {}; },
      };
    },
    press(sel) {
      const e = typeof sel === "string" ? one(sel) : sel;
      assert.ok(!e.disabled, `${sel} is disabled`);
      page.clock.tick(1000);
      e.fire("pointerdown"); e.fire("click", { detail: 1 });
    },
    field: (row, name) => one(`input[data-i="${row}"][data-f="${name}"]`),
    // leaving a changed field
    enter(row, name, value) {
      const f = ui.field(row, name);
      assert.ok(!f.disabled, "the field is locked");
      page.clock.tick(1000);
      f.focus(); f.value = value; f.fire("change");
    },
    day: (d) => ui.press(`[data-day="${d}"]`),
    group: (g) => ui.press(`[data-grp="${g}"]`),
    // the table below the curve: "from–to temperature"
    table: () => one("table.rows").rows.slice(1, -1).map((r) => {
      const [from, to, temp] = r.cells;
      return `${from.textContent}–${to.querySelector("input")?.value ?? to.textContent.trim()} ${temp.querySelector("input").value}`;
    }),
    // the programme as the card would send it
    draft: (d) => short(plain(page.normalize(card._prog[d] ?? [])).map((s) => ({ temp: s.t, until: page.toHHMM(s.e) }))),
    sendable: () => ui.shown('[data-act="send"]') && !one('[data-act="send"]').disabled,
    sendLabel: () => ui.text('[data-act="send"]'),
    async send() { ui.press('[data-act="send"]'); await settle(); },
    discard: () => ui.press('[data-act="reset"]'),
    // pointer on the curve: from/to = [minute, °C]
    drag(sel, from, to) {
      const at = ([m, t]) => ({ clientX: card._x(m), clientY: card._y(t), button: 0, pointerId: 1 });
      const svg = one("svg"), [a, b] = [at(from), at(to)];
      one(sel).fire("pointerdown", a); svg.fire("pointermove", b); svg.fire("pointerup", b);
    },
    tap: (seg, minute) => ui.drag(`.seg[data-seg="${seg}"]`, [minute, 20], [minute, 20]),
  };
  ui.update();
  card.connectedCallback();
  return ui;
}

// let the promises of the card finish
export const settle = () => new Promise((done) => setImmediate(done));
