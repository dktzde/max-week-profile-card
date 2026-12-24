// Editing the curve and the table: grid, limits, order, groups of days.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ENTITY, FREE, WORK, WORKDAYS, assertAccepted, climate, loadCard, mount, slots, week } from "./card.mjs";

// one single day (Wednesday, today) with the given programme
const single = (day, config = {}) => { const ui = mount({ config, programme: week({ wednesday: day }) }); ui.day("wednesday"); return ui; };

describe("table", () => {
  test("shows the sections of the day", () => {
    const ui = mount();
    assert.deepEqual(ui.table(), ["00:00–06:00 17", "06:00–22:00 21", "22:00–24:00 17"]);
    ui.day("sunday");
    assert.deepEqual(ui.table(), ["00:00–08:00 17", "08:00–23:00 21", "23:00–24:00 17"]);
  });
  for (const [typed, applied] of [["21.5", 21.5], ["19,5", 19.5], ["20.3", 20.5], ["20.2", 20], ["99", 30.5], ["1", 4.5], ["", 21], ["warm", 21]]) {
    test(`temperature "${typed}" → ${applied}`, () => {
      const ui = single(WORK);
      ui.enter(1, "t", typed);
      assert.equal(ui.draft("wednesday"), `17,06:00,${applied},22:00,17`);
      assert.equal(ui.field(1, "t").value, String(applied), "the field shows what was applied");
    });
  }
  test("limits: the options win over the entity, without both 5 to 30.5", () => {
    const own = single(WORK, { min_temp: 10, max_temp: 25 });
    own.enter(1, "t", "99"); own.enter(0, "t", "1");
    assert.equal(own.draft("wednesday"), "10,06:00,25,22:00,17");
    const none = mount({ attributes: { min_temp: undefined, max_temp: undefined } });
    none.enter(1, "t", "99"); none.enter(0, "t", "1");
    assert.equal(none.draft("wednesday"), "5,06:00,30.5,22:00,17");
  });
  test("temp_step and step_minutes change the grid", () => {
    const ui = single(WORK, { temp_step: 1, step_minutes: 15 });
    ui.enter(1, "t", "20.6"); ui.enter(0, "e", "06:10");
    assert.equal(ui.draft("wednesday"), "17,06:15,21,22:00,17");
  });
  for (const [typed, applied] of [["06:32", "06:30"], ["06:33", "06:35"], ["23:00", "21:55"], ["00:00", "00:05"], ["", "06:00"]]) {
    test(`end of the first section "${typed}" → ${applied}`, () => {
      const ui = single(WORK);
      ui.enter(0, "e", typed);
      assert.equal(ui.draft("wednesday"), `17,${applied},21,22:00,17`);
    });
  }
  test("the last section always ends at 24:00 and has no time field", () => {
    const ui = mount();
    assert.ok(!ui.shown('input[data-i="2"][data-f="e"]'));
    assert.match(ui.table()[2], /–24:00 /);
  });
  test("Enter applies the value by leaving the field", () => {
    const ui = single(WORK);
    const f = ui.field(1, "t");
    f.focus(); f.type("19,3");
    assert.equal(ui.draft("wednesday"), WORK, "nothing applied while typing");
    assert.ok(f.fire("keydown", { key: "Enter" }).defaultPrevented);
    assert.equal(ui.card.shadowRoot.activeElement, null);
    assert.equal(ui.draft("wednesday"), "17,06:00,19.5,22:00,17");
    assert.equal(ui.field(1, "t").value, "19.5");
  });
  test("a redraw while typing keeps the field, the focus and the typed text", () => {
    const ui = mount();
    const f = ui.field(1, "t");
    f.focus(); f.value = "2";
    ui.update({ [ENTITY]: climate(week({ sunday: "18" })) });
    assert.equal(ui.field(1, "t"), f);
    assert.equal(ui.card.shadowRoot.activeElement, f);
    assert.equal(f.value, "2");
    assert.equal(ui.draft("wednesday"), WORK);
  });
  test("a value typed for another day is discarded", () => {
    const ui = single(WORK);
    const f = ui.field(1, "t");
    ui.card._setDay("sunday");
    f.value = "25"; f.fire("change");
    assert.equal(ui.draft("sunday"), FREE);
    assert.equal(ui.draft("wednesday"), WORK);
  });
});

describe("deleting and inserting", () => {
  test("✕: the left temperature fills the gap, for the first section the right one", () => {
    const ui = single("17,06:00,21,09:00,18,16:00,20");
    ui.press('[data-del="1"]');
    assert.equal(ui.draft("wednesday"), "17,09:00,18,16:00,20");
    ui.press('[data-del="0"]');
    assert.equal(ui.draft("wednesday"), "18,16:00,20");
  });
  test("deleting between two equal sections leaves one", () => {
    const ui = single(WORK);
    ui.press('[data-del="1"]');
    assert.deepEqual(ui.table(), ["00:00–24:00 17"]);
    assert.ok(!ui.shown("[data-del]"), "the only section cannot be deleted");
  });
  test("a tap that began before the field was committed does not delete the row", () => {
    const ui = single(WORK);
    const x = ui.one('[data-del="1"]');
    x.fire("pointerdown");
    ui.enter(1, "t", "22");
    ui.one('[data-del="1"]').fire("click", { detail: 1 });
    assert.equal(ui.draft("wednesday"), "17,06:00,22,22:00,17");
  });
  test("+ Section splits the longest section in the middle", () => {
    const ui = single(WORK);
    ui.press("[data-add]");
    assert.equal(ui.draft("wednesday"), "17,06:00,21,14:00,22,22:00,17");
  });
  test("the new section is 1 °C colder if 1 °C warmer is the neighbour or above the limit", () => {
    const a = single("17,02:00,20,20:00,21"); a.press("[data-add]");
    assert.equal(a.draft("wednesday"), "17,02:00,20,11:00,19,20:00,21");
    const b = single("30.5"); b.press("[data-add]");
    assert.equal(b.draft("wednesday"), "30.5,12:00,29.5");
  });
  test("a section of one step cannot be split", () => {
    const ui = single("17,06:00,21,06:05,17");
    ui.card._insert(1, 362);
    assert.equal(ui.table().length, 3);
    assert.equal(ui.draft("wednesday"), "17,06:00,21,06:05,17");
  });
});

describe("curve", () => {
  test("dragging a step changes the temperature in steps of 0.5 up to the limits", () => {
    const ui = single(WORK);
    ui.drag('.seg[data-seg="1"]', [800, 21], [800, 19.4]);
    assert.equal(ui.draft("wednesday"), "17,06:00,19.5,22:00,17");
    ui.drag('.seg[data-seg="1"]', [800, 19.5], [800, 90]);
    assert.equal(ui.draft("wednesday"), "17,06:00,30.5,22:00,17");
  });
  test("dragging an edge changes the time in steps of 5 minutes", () => {
    const ui = single(WORK);
    ui.drag('.edgeh[data-edge="0"]', [360, 19], [438, 19]);
    assert.equal(ui.draft("wednesday"), "17,07:20,21,22:00,17");
  });
  test("an edge dragged beyond its neighbour removes the section", () => {
    const ui = single("17,06:00,21,09:00,18");
    ui.drag('.edgeh[data-edge="0"]', [360, 19], [900, 19]);
    assert.equal(ui.draft("wednesday"), "17,09:00,18");
    ui.drag('.edgeh[data-edge="0"]', [540, 17], [1440, 17]);
    assert.equal(ui.draft("wednesday"), "17");
  });
  test("a click selects the step, its ✕ deletes it", () => {
    const ui = single(WORK);
    ui.tap(1, 800);
    assert.equal(ui.draft("wednesday"), WORK);
    ui.one(".delbtn").fire("pointerdown");
    assert.equal(ui.draft("wednesday"), "17");
  });
  test("a double click adds a section at that time, two slow clicks do not", () => {
    const ui = single(WORK);
    ui.tap(1, 603); ui.page.clock.tick(500); ui.tap(1, 603);
    assert.equal(ui.draft("wednesday"), WORK);
    ui.page.clock.tick(500);
    ui.tap(1, 603); ui.page.clock.tick(100); ui.tap(1, 603);
    assert.equal(ui.draft("wednesday"), "17,06:00,21,10:05,22,22:00,17");
  });
  test("a right click deletes and never drags", () => {
    const ui = single(WORK);
    ui.one('.seg[data-seg="1"]').fire("pointerdown", { button: 2 });
    assert.ok(!ui.card._dragging);
    ui.one('.seg[data-seg="1"]').fire("contextmenu");
    assert.equal(ui.draft("wednesday"), "17");
  });
});

describe("groups of days", () => {
  test("starts with the group of today if its days are equal, otherwise with today", () => {
    assert.ok(mount().one('[data-grp="wd"]').classes.includes("on"));
    const ui = mount({ programme: week({ friday: "20" }) });
    assert.ok(ui.one('[data-day="wednesday"]').classes.includes("on"));
  });
  test("a change applies to all days of the group and to no other day", () => {
    const ui = mount();
    ui.enter(1, "t", "22");
    for (const d of WORKDAYS) assert.equal(ui.draft(d), "17,06:00,22,22:00,17", d);
    for (const d of ["saturday", "sunday"]) assert.equal(ui.draft(d), FREE, d);
    // the days are copies: a later change of one day does not touch the others
    ui.day("monday"); ui.enter(1, "t", "19");
    assert.equal(ui.draft("tuesday"), "17,06:00,22,22:00,17");
  });
  test("copying a day: the dialog asks which day applies to all", () => {
    const ui = mount({ programme: week({ thursday: "20" }) });
    ui.group("wd");
    assert.match(ui.text(".dlg"), /^Thu differs from the other days\./);
    const pick = ui.one(".dlg-pick");
    assert.equal(pick.value, "wednesday");
    pick.value = "thursday"; pick.fire("change");
    ui.press('[data-dlg="ok"]');
    assert.ok(!ui.shown(".dlg"));
    for (const d of WORKDAYS) assert.equal(ui.draft(d), "20", d);
    assert.equal(ui.draft("saturday"), FREE);
    assert.equal(ui.sendLabel(), "Send (Mon Tue Wed Fri)");
  });
  test("cancelling the dialog changes nothing and returns to the day shown before", () => {
    const ui = mount();
    ui.day("sunday"); ui.group("all");
    const pick = ui.one(".dlg-pick");
    pick.value = "monday"; pick.fire("change");
    ui.press('[data-dlg="cancel"]');
    assert.equal(ui.card._day, "sunday");
    assert.ok(!ui.sendable());
  });
  test("cards of the same group show the same day, other cards do not follow", () => {
    const page = loadCard();
    const [a, b, c] = ["x", "x", "y"].map((group) => mount({ page, config: { group } }));
    a.day("sunday");
    assert.equal(b.card._day, "sunday");
    assert.equal(c.card._day, "wednesday");
    b.card.disconnectedCallback();
    a.day("friday");
    assert.equal(b.card._day, "sunday", "a removed card no longer listens");
  });
});

describe("limits of the programme", () => {
  const points = (n) => Array.from({ length: n }, (_, i) => (i < n - 1 ? `${17 + (i % 2)},${String(i + 1).padStart(2, "0")}:00` : `${17 + (i % 2)}`)).join(",");
  test("13 switching points can be sent, 14 cannot", () => {
    const ui = single(points(12));
    ui.press("[data-add]");
    assert.equal(slots(ui.draft("wednesday")).length, 13);
    assert.ok(ui.sendable());
    ui.press("[data-add]");
    assert.ok(!ui.sendable());
    assert.equal(ui.text(".msg"), "Wed: 14 switching points (at most 13)");
  });
  test("equal neighbours count as one switching point", () => {
    const ui = single(points(13));
    ui.enter(0, "t", "16");
    ui.press("[data-add]");
    assert.ok(!ui.sendable());
    const at = ui.card._sel, day = ui.card._prog.wednesday;
    ui.enter(at, "t", String(day[at - 1].t));
    assert.ok(ui.sendable());
  });
  test("max_points is an option", () => {
    const ui = single(WORK, { max_points: 3 });
    ui.press("[data-add]");
    assert.equal(ui.text(".msg"), "Wed: 4 switching points (at most 3)");
  });
  test("a blocked temperature is named and cannot be sent, both ends of the range included", () => {
    const ui = single(WORK, { forbidden: [[5, 8.5]] });
    for (const [t, ok] of [["9", true], ["8.5", false], ["5", false], ["4.5", true]]) {
      ui.enter(0, "t", t);
      assert.equal(ui.sendable(), ok, `${t} °C`);
    }
    ui.enter(0, "t", "7");
    assert.equal(ui.text(".msg"), "Wed: 7 °C blocked");
    assert.ok(ui.shown(".bad"));
  });
});

describe("link_midnight", () => {
  const linked = (day) => single(day, { link_midnight: true });
  test("the last section sets the section from 00:00, in the table and by dragging either of them", () => {
    const ui = linked(WORK);
    assert.ok(ui.field(0, "t").disabled);
    ui.enter(2, "t", "16");
    assert.equal(ui.draft("wednesday"), "16,06:00,21,22:00,16");
    ui.drag('.seg[data-seg="0"]', [100, 16], [100, 18]);
    assert.equal(ui.draft("wednesday"), "18,06:00,21,22:00,18");
    ui.drag('.seg[data-seg="2"]', [1400, 18], [1400, 15]);
    assert.equal(ui.draft("wednesday"), "15,06:00,21,22:00,15");
  });
  test("the night cannot be deleted or dragged away", () => {
    const ui = linked(WORK);
    assert.deepEqual(ui.all("[data-del]").map((b) => b.dataset.del), ["1"]);
    ui.one('.seg[data-seg="0"]').fire("contextmenu");
    assert.equal(ui.draft("wednesday"), WORK);
    ui.drag('.edgeh[data-edge="0"]', [360, 19], [0, 19]);
    ui.drag('.edgeh[data-edge="1"]', [1320, 19], [1440, 19]);
    assert.equal(ui.draft("wednesday"), "17,00:05,21,23:55,17");
  });
  test("a new section in the night comes before it; a flat day gets one hour", () => {
    const a = linked("17,06:00,21,12:00,17"); a.press("[data-add]");
    assert.equal(a.draft("wednesday"), "17,06:00,21,12:00,18,18:00,17");
    const b = linked("17"); b.press("[data-add]");
    assert.equal(b.draft("wednesday"), "17,12:00,18,13:00,17");
  });
  test("days that differ are listed and aligned with the next change of that day", () => {
    const ui = linked("16,06:00,21,22:00,17");
    assert.match(ui.text(".sync"), /^00:00 differs from the last section on Wed /);
    assert.ok(!ui.sendable());
    ui.enter(1, "t", "20");
    assert.equal(ui.draft("wednesday"), "17,06:00,20,22:00,17");
    assert.ok(!ui.shown(".sync"));
  });
  test("without the option both sections are independent", () => {
    const ui = single(WORK);
    ui.enter(2, "t", "16");
    assert.equal(ui.draft("wednesday"), "17,06:00,21,22:00,16");
  });
});

test("whatever is edited, the result is a programme max2mqtt accepts", () => {
  // reproducible random numbers
  let seed = 20260114;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (const link_midnight of [false, true]) {
    const ui = single(WORK, { link_midnight });
    for (let k = 0; k < 150; k++) {
      const n = ui.card._prog.wednesday.length, i = rnd(n), what = rnd(6), minute = rnd(1441), temp = 3 + rnd(300) / 10;
      if (what === 0 && !ui.field(i, "t").disabled) ui.enter(i, "t", String(temp));
      else if (what === 1 && i < n - 1) ui.enter(i, "e", ui.page.toHHMM(Math.min(1439, minute)));
      else if (what === 2 && n < 13) ui.press("[data-add]");
      else if (what === 3 && ui.shown(`[data-del="${i}"]`)) ui.press(`[data-del="${i}"]`);
      else if (what === 4) ui.drag(`.seg[data-seg="${i}"]`, [700, 20], [700, 20 + rnd(20) - 10]);
      else if (what === 5 && i < n - 1) ui.drag(`.edgeh[data-edge="${i}"]`, [700, 20], [minute, 20]);
      assertAccepted(slots(ui.draft("wednesday")));
      assert.equal(ui.sendable(), ui.draft("wednesday") !== WORK);
      if (link_midnight) { const d = ui.card._prog.wednesday; assert.equal(d[0].t, d[d.length - 1].t); }
    }
  }
});
