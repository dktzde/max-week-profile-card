// Configuration, start programme, states of the entity, header, history.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DAYS, ENTITY, FREE, NOW, RF, WORK, climate, loadCard, mount, plain, settle, slots, unavailable, week } from "./card.mjs";

const fresh = (options = {}) => mount({ programme: null, ...options });
const START = '[data-act="start"]';

describe("configuration", () => {
  test("entity is required", () => {
    const { Card } = loadCard();
    for (const config of [undefined, null, {}, { entity: "" }]) assert.throws(() => new Card().setConfig(config), { message: "entity is required" });
  });
  test("defaults as documented in the README, own values win", () => {
    const { Card } = loadCard();
    const card = new Card();
    card.setConfig({ entity: ENTITY });
    const { readonly, max_points, step_minutes, temp_step, forbidden, group, learn_days, gain, max_shift, max_k, overshoot_tol, overshoot_weight } = plain(card._config);
    assert.deepEqual({ readonly, max_points, step_minutes, temp_step, forbidden, group, learn_days, gain, max_shift, max_k, overshoot_tol, overshoot_weight },
      { readonly: false, max_points: 13, step_minutes: 5, temp_step: 0.5, forbidden: [], group: "default", learn_days: 14, gain: 0.8, max_shift: 180, max_k: 5, overshoot_tol: 0.5, overshoot_weight: 2 });
    card.setConfig({ entity: ENTITY, max_points: 5 });
    assert.equal(card._config.max_points, 5);
  });
  test("the configuration of Home Assistant is not changed", () => {
    const { Card } = loadCard();
    const config = Object.freeze({ entity: ENTITY, boiler: "climate.test_boiler" });
    new Card().setConfig(config);
    assert.deepEqual(config, { entity: ENTITY, boiler: "climate.test_boiler" });
  });
  test("the card registers itself once and is listed in the card picker", () => {
    const page = loadCard();
    assert.ok(page.Card);
    assert.deepEqual(plain(page.window.customCards).map((c) => c.type), ["max-week-profile-card"]);
  });
  test("card picker: suggests a climate entity with a programme", () => {
    const { Card } = loadCard();
    assert.deepEqual(plain(Card.getStubConfig({ states: { "climate.other": climate(), "sensor.x": climate(week()), [ENTITY]: climate(week()) } })), { entity: ENTITY });
    assert.deepEqual(plain(Card.getStubConfig(undefined)), { entity: "climate.my_thermostat" });
  });
  test("title: option, otherwise the name of the entity; shown as text", () => {
    assert.equal(mount().text(".title"), "Test Room");
    assert.equal(mount({ config: { title: "A <b>B</b>" } }).text(".title"), "A <b>B</b>");
  });
});

describe("start programme for a thermostat without one", () => {
  test("offered with the eco temperature, creates an unsent draft for all seven days", async () => {
    const ui = fresh({ attributes: { eco_temp: 16.5 } });
    assert.equal(ui.text(START), "Create a start programme (16.5 °C all week)");
    ui.press(START);
    assert.deepEqual(ui.calls, []);
    assert.deepEqual(DAYS.map(ui.draft), DAYS.map(() => "16.5"));
    assert.equal(ui.sendLabel(), "Send (Mon Tue Wed Thu Fri Sat Sun)");
    ui.enter(0, "t", "18");
    await ui.send();
    assert.deepEqual(ui.calls.map((c) => c.data.value), ["18", "18", "18", "18", "18", "16.5", "16.5"]);
  });
  for (const [name, attributes, config, temp] of [
    ["no eco temperature", {}, {}, "17"],
    ["eco temperature is 0", { eco_temp: 0 }, {}, "17"],
    ["eco temperature between two steps", { eco_temp: 16.8 }, {}, "17"],
    ["step of 1 °C", { eco_temp: 16.5 }, { temp_step: 1 }, "17"],
    ["below the lowest temperature", { eco_temp: 6 }, { min_temp: 15.2 }, "15.5"],
    ["above the highest temperature", { eco_temp: 25 }, { max_temp: 19.7 }, "19.5"],
    ["blocked: the closest allowed one", { eco_temp: 16 }, { forbidden: [[15, 17.5]] }, "14.5"],
    ["blocked: the warmer one at the same distance", { eco_temp: 16 }, { forbidden: [[15.5, 16.5]] }, "17"],
  ]) test(`temperature – ${name}: ${temp} °C`, () => {
    const ui = fresh({ attributes, config });
    ui.press(START);
    assert.equal(ui.draft("monday"), temp);
  });
  test("no allowed temperature: explained instead of offered", () => {
    const ui = fresh({ config: { forbidden: [[0, 40]] } });
    assert.ok(!ui.shown(START));
    assert.match(ui.text(".empty"), /No allowed temperature/);
  });
  test("discarding removes the draft and offers it again", () => {
    const ui = fresh();
    ui.press(START); ui.discard();
    assert.ok(ui.shown(START) && !ui.shown("svg"));
  });
  test("the draft survives new states without a programme; a programme from the thermostat becomes the base", () => {
    const ui = fresh();
    ui.press(START); ui.enter(0, "t", "19");
    ui.update({ [ENTITY]: climate(null, { current_temperature: 18 }) });
    assert.equal(ui.draft("monday"), "19");
    ui.update({ [ENTITY]: climate(week({ monday: "19" })) });
    assert.ok(!ui.sendLabel().includes("Mon"));
  });
  test("the button appears when the RF address arrives later", () => {
    const ui = fresh({ attributes: { device_rf_address: undefined } });
    assert.ok(!ui.shown(START));
    ui.update({ [ENTITY]: climate() });
    assert.ok(ui.shown(START));
  });
  test("not offered on a read-only card or if there is a programme", () => {
    assert.ok(!fresh({ config: { readonly: true } }).shown(START));
    assert.ok(!mount().shown(START));
  });
});

describe("states of the entity", () => {
  test("missing or unavailable: a note instead of the curve, no error; the programme appears later", () => {
    for (const state of [undefined, unavailable()]) {
      const ui = mount({ states: state ? { [ENTITY]: state } : {} });
      assert.equal(ui.text(".empty"), "No week programme (attribute programme missing)");
      assert.ok(ui.one("table.rows").hidden && !ui.shown("svg"));
      ui.update({ [ENTITY]: climate(week()) });
      assert.equal(ui.table().length, 3);
    }
  });
  test("an outage does not lose the draft and afterwards only the changed day is sent", () => {
    const ui = mount();
    ui.day("sunday"); ui.enter(1, "t", "20");
    ui.update({ [ENTITY]: unavailable() });
    assert.equal(ui.draft("sunday"), "17,08:00,20,23:00,17");
    assert.equal(ui.sendLabel(), "Send (Sun)");
    ui.update({ [ENTITY]: climate(week()) });
    assert.equal(ui.sendLabel(), "Send (Sun)");
  });
  test("after an outage the days not edited follow the thermostat", () => {
    const ui = mount();
    ui.day("sunday"); ui.enter(1, "t", "20");
    ui.update({ [ENTITY]: unavailable() });
    ui.update({ [ENTITY]: climate(week({ monday: "19" })) });
    assert.equal(ui.draft("monday"), "19");
    assert.equal(ui.sendLabel(), "Send (Sun)");
  });
  test("discarding during an outage shows the note, afterwards the programme", () => {
    const ui = mount();
    ui.day("sunday"); ui.enter(1, "t", "20");
    ui.update({ [ENTITY]: unavailable() });
    ui.discard();
    assert.ok(!ui.shown("svg"));
    ui.update({ [ENTITY]: climate(week()) });
    assert.equal(ui.draft("sunday"), FREE);
    assert.ok(!ui.sendable());
  });
  test("the thermostat forgets its programme: only the edited day is left as a draft", () => {
    const ui = mount();
    ui.day("sunday"); ui.enter(1, "t", "20");
    ui.update({ [ENTITY]: climate() });
    assert.equal(ui.sendLabel(), "Send (Sun)");
    assert.equal(ui.draft("monday"), "");
  });
  test("a new programme from the thermostat is shown if nothing was edited", () => {
    const ui = mount();
    ui.update({ [ENTITY]: climate(week({ wednesday: "20" })) });
    assert.equal(ui.draft("wednesday"), "20");
    assert.ok(!ui.sendable());
  });
  test("a day changed elsewhere is not overwritten by the draft of another day", async () => {
    const ui = mount();
    ui.day("monday"); ui.enter(1, "t", "22");
    ui.update({ [ENTITY]: climate(week({ sunday: "19" })) });
    assert.equal(ui.draft("monday"), "17,06:00,22,22:00,17");
    assert.equal(ui.sendLabel(), "Send (Mon)");
    assert.equal(ui.draft("sunday"), "19");
    ui.discard();
    assert.equal(ui.draft("monday"), WORK);
    assert.equal(ui.draft("sunday"), "19", "discarding brings back the newest programme");
  });
  test("the edited day changed elsewhere: the draft stays; if both are equal nothing is left to send", () => {
    const ui = mount();
    ui.day("monday"); ui.enter(1, "t", "22");
    ui.update({ [ENTITY]: climate(week({ monday: "19" })) });
    assert.equal(ui.draft("monday"), "17,06:00,22,22:00,17");
    assert.equal(ui.sendLabel(), "Send (Mon)");
    ui.update({ [ENTITY]: climate(week({ monday: "17,06:00,22,22:00,17" })) });
    assert.ok(!ui.sendable());
  });
  test("a group of which one day changed elsewhere: only the edited days are sent, the day alone is shown", () => {
    const ui = mount({ programme: week({ thursday: "17,06:00,22,22:00,17" }) });
    ui.group("wd");
    const pick = ui.one(".dlg-pick");
    pick.value = "thursday"; pick.fire("change"); ui.press('[data-dlg="ok"]');
    ui.update({ [ENTITY]: climate(week({ thursday: "19" })) });
    assert.equal(ui.draft("thursday"), "19");
    assert.equal(ui.sendLabel(), "Send (Mon Tue Wed Fri)");
    assert.ok(!ui.one('[data-grp="wd"]').classes.includes("on"));
  });
  test("other changes do not redraw the card", () => {
    const ui = mount();
    const svg = ui.one("svg");
    ui.update({ [ENTITY]: climate(week(), { current_temperature: 21 }) });
    assert.equal(ui.one("svg"), svg);
  });

  // max2mqtt lists only the days it knows, e.g. after sending a single day to a new thermostat
  const partial = (options = {}) => { const { wednesday, ...rest } = week(); return mount({ programme: rest, ...options }); };
  test("a missing day does not disturb the other days", async () => {
    const ui = partial();
    ui.day("sunday"); ui.enter(1, "t", "20");
    await ui.send();
    assert.deepEqual(ui.calls.map((c) => c.data.value), ["17,08:00,20,23:00,17"]);
  });
  test("a missing day can be filled from another day with the dialog", () => {
    const ui = partial();
    ui.group("wd");
    const pick = ui.one(".dlg-pick");
    pick.value = "monday"; pick.fire("change"); ui.press('[data-dlg="ok"]');
    assert.equal(ui.draft("wednesday"), WORK);
    assert.equal(ui.sendLabel(), "Send (Wed)");
  });
  test("+ Section works on a missing day", () => {
    const ui = partial();
    ui.press("[data-add]");
    assert.notEqual(ui.draft("wednesday"), "");
    assert.ok(ui.sendable());
  });
  test("+ Section on a missing day: the whole day at the eco temperature, then split as usual; only this day is sent", async () => {
    const ui = partial({ attributes: { eco_temp: 16.5 } });
    ui.press("[data-add]");
    assert.deepEqual(ui.table(), ["00:00–24:00 16.5"]);
    ui.press("[data-add]");
    assert.equal(ui.draft("wednesday"), "16.5,12:00,17.5");
    await ui.send();
    assert.deepEqual(ui.calls.map((c) => c.data.value), ["16.5,12:00,17.5"]);
  });
  test("+ Section on a missing day without an allowed temperature: explained", () => {
    const ui = partial({ config: { forbidden: [[0, 40]] } });
    ui.press("[data-add]");
    assert.match(ui.text(".msg"), /^No allowed temperature/);
    assert.equal(ui.draft("wednesday"), "");
  });
  test("a whole group is missing: + Section fills all its days", () => {
    const { saturday, sunday, ...rest } = week(), ui = mount({ programme: rest });
    ui.group("we"); ui.press("[data-add]");
    assert.equal(ui.sendLabel(), "Send (Sat Sun)");
  });
  test("a missing day is never applied to the other days", async () => {
    const ui = partial();
    ui.group("wd");
    assert.deepEqual(ui.all(".dlg-pick option").map((o) => o.value), ["monday", "tuesday", "thursday", "friday"]);
    if (!ui.one('[data-dlg="ok"]').disabled) ui.press('[data-dlg="ok"]');
    assert.equal(ui.draft("monday"), WORK);
    if (ui.sendable()) await ui.send();
    for (const c of ui.calls) assert.notEqual(c.data.value, "", c.data.entity_id);
  });
  test("most days are missing: the dialog still starts with a day that exists", () => {
    const { monday, sunday } = week(), ui = mount({ programme: { monday, sunday } });
    ui.group("all");
    assert.equal(ui.one(".dlg-pick").value, "monday");
    ui.press('[data-dlg="ok"]');
    assert.equal(ui.sendLabel(), "Send (Tue Wed Thu Fri Sat Sun)");
    assert.equal(ui.draft("sunday"), WORK);
  });
  test("the day chosen in the dialog is removed meanwhile: the dialog closes, nothing changes", () => {
    const ui = mount({ programme: week({ thursday: "20" }) });
    ui.group("wd");
    const { wednesday, ...rest } = week({ thursday: "20" });
    ui.update({ [ENTITY]: climate(rest) });
    assert.ok(!ui.shown(".dlg") && !ui.sendable());
    assert.equal(ui.draft("monday"), WORK);
  });
});

describe("read-only card, header, language", () => {
  test("read-only: curve without fields, buttons or handles", () => {
    const ui = mount({ config: { readonly: true } });
    assert.ok(ui.shown("svg .line") && ui.one("table.rows").hidden);
    for (const sel of ['[data-act="send"]', '[data-act="reset"]', ".hit", "input"]) assert.ok(!ui.shown(sel), sel);
  });
  test("reference: drawn as a second curve", () => {
    const ui = mount({ config: { reference: "climate.test_boiler" }, states: { [ENTITY]: climate(week()), "climate.test_boiler": climate(week()) } });
    assert.ok(ui.shown(".ref"));
  });
  for (const [state, text, cls] of [["12.4", "12", null], ["50", "50", "warn"], ["80", "80", "alarm"], ["unavailable", "–", "na"]]) {
    test(`duty cycle ${state}`, () => {
      const ui = mount({ config: { duty_cycle: "sensor.test_duty" }, states: { [ENTITY]: climate(week()), "sensor.test_duty": { state, attributes: {} } } });
      assert.equal(ui.text(".duty"), `Radio ${text} %`);
      assert.deepEqual(ui.one(".duty").classes, cls ? ["duty", cls] : ["duty"]);
    });
  }
  test("the duty cycle is updated without redrawing the card", () => {
    const ui = mount({ config: { duty_cycle: "sensor.test_duty" }, states: { [ENTITY]: climate(week()), "sensor.test_duty": { state: "3", attributes: {} } } });
    const svg = ui.one("svg");
    ui.update({ "sensor.test_duty": { state: "85", attributes: {} } });
    assert.equal(ui.text(".duty"), "Radio 85 %");
    assert.equal(ui.one("svg"), svg);
  });
  test("language: from Home Assistant, the option wins", () => {
    assert.equal(mount({ language: "de-CH" }).sendLabel(), "Senden");
    assert.equal(mount({ language: "fr" }).sendLabel(), "Send");
    assert.equal(mount({ language: "en", config: { language: "de" } }).sendLabel(), "Senden");
  });
  test("two cards with different languages keep their own", () => {
    const page = loadCard();
    const german = mount({ page, config: { language: "de", group: "a" } });
    mount({ page, config: { language: "en", group: "b" } });
    german.day("sunday");
    assert.equal(german.sendLabel(), "Senden");
    german.enter(1, "t", "20.5");
    assert.equal(german.sendLabel(), "Senden (So)");
    assert.match(german.text("svg"), /20,5/);
  });
  test("two cards with different languages: also messages after sending", async () => {
    const page = loadCard();
    let english;
    const german = mount({ page, config: { language: "de", group: "a" }, onCall: () => english.update() });
    english = mount({ page, config: { language: "en", group: "b" } });
    german.day("sunday"); german.enter(1, "t", "20.5");
    await german.send();
    assert.equal(german.text(".msg"), "Gesendet: So – Quittung in einigen Sekunden.");
  });
});

describe("history", () => {
  const VALVE = "sensor.test_room_valve_aperture";
  const states = { [ENTITY]: climate(week()), [VALVE]: { state: "30", attributes: {} } };
  const h = 3600000;
  const onHistory = ({ entity_ids: [e] }) => ({ [e]: e === VALVE ? [{ s: "40", lu: (NOW - 20 * h) / 1000 }, { s: "unavailable", lu: (NOW - 5 * h) / 1000 }, { s: "10", lu: (NOW - h) / 1000 }]
    : [{ a: { current_temperature: 19 }, lu: (NOW - 20 * h) / 1000 }, { a: { current_temperature: 21 }, lu: (NOW - h) / 1000 }] });
  test("nothing is loaded until it is switched on; then the last 24 hours, yesterday paler", async () => {
    const ui = mount({ states, onHistory });
    assert.deepEqual(ui.requests, []);
    ui.press('[data-act="valve"]'); await settle();
    assert.deepEqual(ui.requests.map((r) => r.entity_ids[0]), [VALVE, ENTITY]);
    assert.equal(Date.parse(ui.requests[0].end_time) - Date.parse(ui.requests[0].start_time), 24 * h);
    assert.deepEqual(ui.all("svg .valve").map((p) => p.classes.includes("old")), [true, false]);
    assert.equal(ui.all("svg .ist").length, 2);
    assert.equal(ui.page.store.get("max-week-profile-valve"), "1");
  });
  test("another weekday: the last past one, midnight to midnight", async () => {
    const ui = mount({ states, onHistory });
    ui.press('[data-act="valve"]'); await settle();
    ui.day("thursday"); await settle();
    const r = ui.requests.at(-1);
    assert.equal(Date.parse(r.start_time), new Date(2026, 0, 8).getTime());
    assert.equal(Date.parse(r.end_time), new Date(2026, 0, 9).getTime());
  });
  test("loaded once per page and again after 5 minutes", async () => {
    const page = loadCard();
    const [a, b] = [1, 2].map(() => mount({ page, states, onHistory, config: { readonly: true, valve: VALVE } }));
    await settle();
    assert.equal(a.requests.length + b.requests.length, 1);
    page.clock.tick(301000); await settle();
    assert.equal(a.requests.length + b.requests.length, 2);
  });
  test("a hidden card loads nothing until it becomes visible", async () => {
    let seen;
    const page = loadCard({ IntersectionObserver: class { constructor(fn) { seen = fn; } observe() {} disconnect() {} } });
    const ui = mount({ page, states, onHistory, config: { readonly: true, valve: VALVE } });
    await settle();
    assert.equal(ui.requests.length, 0);
    seen([{ isIntersecting: true }]); await settle();
    assert.equal(ui.requests.length, 1);
  });
  test("a failing request shows a note, the curve stays", async () => {
    const ui = mount({ states, onHistory: () => { throw new Error("no recorder"); } });
    ui.press('[data-act="valve"]'); await settle();
    assert.match(ui.text("svg"), /no history data/);
    assert.ok(ui.shown("svg .line"));
    assert.equal(ui.draft("sunday"), FREE);
  });
});

describe("wish curve (experimental)", () => {
  const WISH = "sensor.test_wish";
  const options = (stored) => ({ config: { wish_script: "script.test_wish", wish_entity: WISH }, states: { [ENTITY]: climate(week()), [WISH]: { state: "ok", attributes: { wunsch: stored ? { [RF]: stored } : {} } } } });
  test("starts as a copy of the thermostat programme; editing it does not change the thermostat programme", () => {
    const ui = mount(options());
    ui.press('[data-mode="wun"]'); ui.enter(1, "t", "22");
    ui.press('[data-mode="dev"]');
    assert.equal(ui.draft("wednesday"), WORK);
    assert.ok(!ui.sendable());
  });
  test("discarding a start programme also removes the wish made from it", () => {
    const o = options();
    const ui = mount({ ...o, states: { ...o.states, [ENTITY]: climate() } });
    ui.press(START); ui.press('[data-mode="wun"]');
    assert.equal(ui.draft("monday"), "17");
    ui.press('[data-mode="dev"]'); ui.discard(); ui.press('[data-mode="wun"]');
    assert.ok(!ui.shown("svg"));
  });
  test("saved with the script, only then counted as saved", async () => {
    const ui = mount({ ...options(), onCall: (u, c) => u.update({ [WISH]: { state: "ok", attributes: { wunsch: { [c.data.rf]: c.data.programm } } } }) });
    ui.press('[data-mode="wun"]'); ui.enter(1, "t", "22");
    ui.press('[data-act="savewish"]'); await settle();
    assert.deepEqual(ui.calls[0].data.programm.monday, slots("17,06:00,22,22:00,17"));
    assert.match(ui.text(".msg"), /^Wish saved/);
    assert.ok(ui.one('[data-act="savewish"]').disabled);
  });
  const wish = (stored) => ({ [WISH]: { state: "ok", attributes: { wunsch: { [RF]: stored } } } });
  const HOT = "17,06:00,22,22:00,17";
  test("a wish changed elsewhere does not touch the edited day and is not overwritten", () => {
    const ui = mount(options(week()));
    ui.press('[data-mode="wun"]'); ui.day("monday"); ui.enter(1, "t", "22");
    ui.update(wish(week({ sunday: "19" })));
    assert.equal(ui.draft("monday"), HOT);
    assert.equal(ui.draft("sunday"), "19");
    ui.discard();
    assert.equal(ui.draft("monday"), WORK);
  });
  test("without a saved wish the days not edited follow the thermostat", () => {
    const ui = mount(options());
    ui.press('[data-mode="wun"]'); ui.day("monday"); ui.enter(1, "t", "22");
    ui.update({ [ENTITY]: climate(week({ monday: "18", sunday: "19" })) });
    assert.equal(ui.draft("monday"), HOT);
    assert.equal(ui.draft("sunday"), "19");
  });
  for (const [name, gone] of [["thermostat", { [ENTITY]: unavailable() }], ["wish_entity", { [WISH]: { state: "unavailable", attributes: {} } }]]) {
    test(`an outage of the ${name} keeps the draft of the wish and the saved wish`, () => {
      const saved = week({ sunday: "20" }), ui = mount(options(saved));
      ui.press('[data-mode="wun"]'); ui.day("monday"); ui.enter(1, "t", "22");
      const check = () => { assert.equal(ui.draft("monday"), HOT); assert.equal(ui.draft("sunday"), "20"); assert.deepEqual(plain(ui.card._dirtyDays()), ["monday"]); };
      ui.update(gone); check();
      ui.update({ [ENTITY]: climate(week()), ...wish(saved) }); check();
    });
  }
  test("a draft for the thermostat and a saved wish both survive an outage", () => {
    const ui = mount(options(week({ sunday: "20" })));
    ui.day("monday"); ui.enter(1, "t", "22");
    ui.update({ [ENTITY]: unavailable() });
    ui.press('[data-mode="wun"]');
    assert.equal(ui.draft("sunday"), "20");
    ui.press('[data-mode="dev"]');
    assert.equal(ui.sendLabel(), "Send (Mon)");
  });
  test("an edit made while the wish is being saved is still unsaved afterwards", async () => {
    let done;
    const ui = mount({ ...options(week()), onCall: (u, c) => new Promise((r) => { done = () => { u.update(wish(c.data.programm)); r(); }; }) });
    ui.press('[data-mode="wun"]'); ui.day("monday"); ui.enter(1, "t", "22");
    ui.press('[data-act="savewish"]'); await settle();
    ui.day("sunday"); ui.enter(1, "t", "20");
    done(); await settle();
    assert.deepEqual(plain(ui.card._dirtyDays()), ["sunday"]);
    assert.ok(!ui.one('[data-act="savewish"]').disabled);
  });
  test("a wish put back to the old value while it is being saved is still unsaved afterwards", async () => {
    let done;
    const ui = mount({ ...options(week()), onCall: (u, c) => new Promise((r) => { done = () => { u.update(wish(c.data.programm)); r(); }; }) });
    ui.press('[data-mode="wun"]'); ui.day("monday"); ui.enter(1, "t", "22");
    ui.press('[data-act="savewish"]'); await settle();
    ui.enter(1, "t", "21");
    ui.update(wish(week({ sunday: "19" })));   // another change is reported first
    done(); await settle();
    assert.equal(ui.draft("monday"), WORK);
    assert.deepEqual(plain(ui.card._dirtyDays()), ["monday"]);
  });
  test("the saved wish stays while the thermostat is unavailable, also without a draft", () => {
    const ui = mount(options(week({ sunday: "20" })));
    ui.press('[data-mode="wun"]');
    ui.update({ [ENTITY]: unavailable() });
    assert.equal(ui.draft("sunday"), "20");
    ui.press('[data-act="calc"]');
    assert.equal(ui.text(".msg"), "RF address unknown");
    ui.update({ [ENTITY]: climate(week()), ...wish(week({ sunday: "18" })) });
    assert.equal(ui.draft("sunday"), "18");
  });
  test("a wish that does not arrive is reported and can be saved again", async () => {
    const ui = mount(options());
    ui.press('[data-mode="wun"]'); ui.enter(1, "t", "22");
    ui.press('[data-act="savewish"]');
    for (let i = 0; i < 25; i++) { await settle(); ui.page.clock.tick(250); }
    await settle();
    assert.match(ui.text(".msg"), /^Error: Wish did not arrive/);
    assert.ok(!ui.one('[data-act="savewish"]').disabled);
  });
});
