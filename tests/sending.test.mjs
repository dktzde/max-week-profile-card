// Send, Discard, acknowledgement, several thermostats in one room.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DAYS, ENTITY, FREE, NOW, RF, WEEKEND, WORK, WORKDAYS, assertAccepted, climate, mount, settle, short, slots, unavailable, week } from "./card.mjs";

const CHANGED = "17,06:00,22,22:00,17";
const texts = (ui) => ui.calls.map((c) => [c.data.entity_id, c.data.value]);
const textEntity = (day, rf = RF) => `text.max_${rf.toLowerCase()}_week_profile_${day}`;
const isoAt = (ms) => new Date(ms).toISOString();

describe("sending", () => {
  test("nothing changed: nothing to send or discard", () => {
    const ui = mount();
    assert.ok(!ui.sendable());
    assert.ok(ui.one('[data-act="reset"]').disabled);
  });
  test("text entities: one command per changed day, unchanged days are not sent", async () => {
    const ui = mount();
    ui.day("sunday"); ui.enter(1, "t", "20.5"); ui.enter(0, "e", "09:05");
    ui.day("tuesday"); ui.enter(1, "t", "22");
    assert.equal(ui.sendLabel(), "Send (Tue Sun)");
    await ui.send();
    assert.deepEqual(ui.calls.map((c) => `${c.domain}.${c.service}`), ["text.set_value", "text.set_value"]);
    assert.deepEqual(texts(ui), [[textEntity("tuesday"), CHANGED], [textEntity("sunday"), "17,09:05,20.5,23:00,17"]]);
    assert.equal(ui.text(".msg"), "Sent: Tue Sun – acknowledgement in a few seconds.");
  });
  test("send_script: one call with the address and the changed days as temperature/until", async () => {
    const ui = mount({ config: { send_script: "script.test_send" } });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.deepEqual(ui.calls, [{ domain: "script", service: "test_send", response: true,
      data: { rf: RF, programm: Object.fromEntries(WORKDAYS.map((d) => [d, slots(CHANGED)])) } }]);
  });
  test("equal neighbours are merged before sending, the last point is 24:00", async () => {
    const ui = mount({ config: { send_script: "script.test_send" }, programme: week({ wednesday: "17,06:00,21,09:00,19,16:00,21,22:00,17" }) });
    ui.enter(2, "t", "21");
    assert.equal(ui.table().length, 5);
    await ui.send();
    const sent = ui.calls[0].data.programm.wednesday;
    assertAccepted(sent);
    assert.equal(short(sent), WORK);
  });
  test("a change taken back is not sent", () => {
    const ui = mount();
    ui.enter(1, "t", "22"); ui.enter(1, "t", "21");
    assert.ok(!ui.sendable());
  });
  test("the same day written differently is no change", () => {
    const ui = mount();
    ui.card._prog.monday = [{ t: 17, e: 100 }, { t: 17, e: 360 }, { t: 21, e: 1320 }, { t: 17, e: 1440 }];
    ui.card._render();
    assert.ok(!ui.sendable());
  });
  test("the new state from the thermostat clears the changed days", async () => {
    const ui = mount({ onCall: (u) => u.update({ [ENTITY]: climate(week(Object.fromEntries(WORKDAYS.map((d) => [d, CHANGED])))) }) });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.ok(!ui.sendable());
    assert.equal(ui.draft("monday"), CHANGED);
  });
  test("while sending, Send and Discard are locked", async () => {
    let done;
    const ui = mount({ config: { send_script: "script.test_send" }, onCall: () => new Promise((r) => { done = r; }) });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.equal(ui.text(".msg"), "Sending …");
    assert.ok(!ui.sendable() && ui.one('[data-act="reset"]').disabled);
    ui.card._discard();
    assert.equal(ui.draft("monday"), CHANGED, "Discard does nothing while sending");
    done(); await settle();
    assert.ok(!ui.one('[data-act="reset"]').disabled);
    assert.equal(ui.calls.length, 1);
  });
  for (const [name, answer, text] of [
    ["the script refuses with a reason", { response: { ok: false, message: "duty cycle too high" } }, "Error: Room: duty cycle too high"],
    ["the script refuses without a reason", { response: { ok: false } }, "Error: Room: rejected by the script"],
  ]) test(`${name}: error shown, the draft stays and can be sent again`, async () => {
    const ui = mount({ config: { send_script: "script.test_send" }, onCall: () => answer });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.equal(ui.text(".msg"), text);
    assert.ok(ui.one(".msg").classes.includes("err"));
    assert.equal(ui.draft("monday"), CHANGED);
    assert.ok(ui.sendable());
  });
  test("a failing service call is shown and stops the remaining days", async () => {
    const ui = mount({ onCall: () => { throw new Error("not found"); } });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.equal(ui.text(".msg"), "Error: not found");
    assert.equal(ui.calls.length, 1);
    assert.ok(ui.sendable());
  });
  test("without the RF address nothing is sent", async () => {
    const ui = mount({ attributes: { device_rf_address: undefined } });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.equal(ui.text(".msg"), `Error: RF address of ${ENTITY} unknown`);
    assert.deepEqual(ui.calls, []);
  });
  test("the text of an error is shown as text, not read as HTML", async () => {
    const ui = mount({ config: { send_script: "script.test_send" }, onCall: () => ({ response: { ok: false, message: "use <rf> as address" } }) });
    ui.enter(1, "t", "22");
    await ui.send();
    assert.equal(ui.text(".msg"), "Error: Room: use <rf> as address");
  });
});

describe("discard", () => {
  test("brings back the programme of the thermostat on all days", () => {
    const ui = mount();
    ui.enter(1, "t", "22"); ui.day("sunday"); ui.press("[data-add]");
    ui.discard();
    for (const d of DAYS) assert.equal(ui.draft(d), WEEKEND.includes(d) ? FREE : WORK, d);
    assert.ok(!ui.sendable());
  });
  test("a later edit does not change the remembered programme", () => {
    const ui = mount();
    ui.enter(1, "t", "22"); ui.discard(); ui.enter(1, "t", "19"); ui.discard();
    assert.equal(ui.draft("wednesday"), WORK);
  });
});

describe("acknowledgement", () => {
  // Wednesday changed and sent; then the thermostat reports the given state
  const sent = async (options) => { const ui = mount(options); ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send(); return ui; };
  const report = (ui, state, at = NOW + 5000, programme = week({ wednesday: CHANGED })) =>
    ui.update({ [ENTITY]: climate(programme, { programme_status: { wednesday: { state, at: isoAt(at) } } }) });
  test("waiting, confirmed", async () => {
    const ui = await sent();
    assert.ok(!ui.shown(".ack"), "older max2mqtt without programme_status");
    report(ui, "pending");
    assert.equal(ui.text(".ack"), "Acknowledgement: ⏳ Wed waiting");
    report(ui, "acknowledged");
    assert.match(ui.text(".ack"), /^Thermostat has confirmed: ✓ Wed \d/);
  });
  test("not acknowledged", async () => {
    const ui = await sent();
    report(ui, "not_acknowledged");
    assert.equal(ui.text(".ack-bad"), "✗ Wed not acknowledged – send again");
  });
  test("an old confirmation does not count; without a new one the day was not sent", async () => {
    // the clock of the device may be behind (the old confirmation seems to be in the future)
    for (const at of [NOW - 60000, NOW + 60000]) {
      const ui = mount();
      report(ui, "acknowledged", at, week());
      ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
      assert.equal(ui.text(".ack"), "Acknowledgement: ⏳ Wed waiting");
      ui.page.clock.tick(16000);
      assert.equal(ui.text(".ack"), "Acknowledgement: Wed not sent (unchanged)");
    }
  });
  test("a confirmation counts even if the clock of the device is ahead of Home Assistant", async () => {
    const ui = mount();
    report(ui, "acknowledged", NOW - 90000, week());
    ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
    report(ui, "pending", NOW - 60000);
    assert.equal(ui.text(".ack"), "Acknowledgement: ⏳ Wed waiting");
    report(ui, "acknowledged", NOW - 58000);
    assert.match(ui.text(".ack"), /^Thermostat has confirmed: ✓ Wed \d/);
    ui.page.clock.tick(16000);
    assert.match(ui.text(".ack"), /^Thermostat has confirmed: ✓ Wed \d/);
  });
  test("a confirmation that arrives while the script is still running counts", async () => {
    let done;
    const ui = mount({ config: { send_script: "script.test_send" }, onCall: () => new Promise((r) => { done = r; }) });
    ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
    report(ui, "acknowledged", NOW + 2000);
    ui.page.clock.tick(10000);
    done({ response: { ok: true } }); await settle();
    assert.match(ui.text(".ack"), /^Thermostat has confirmed: ✓ Wed \d/);
  });
  test("the next change removes the acknowledgement", async () => {
    const ui = await sent();
    report(ui, "acknowledged");
    ui.enter(1, "t", "23");
    assert.ok(!ui.shown(".ack"));
  });
  // max2mqtt removes a day the thermostat did not acknowledge from the attribute: the bridge no longer knows it
  test("a day that was not acknowledged keeps the draft and can be sent again", async () => {
    const ui = await sent();
    report(ui, "pending");
    const { wednesday, ...rest } = week();
    report(ui, "not_acknowledged", NOW + 5000, rest);
    assert.equal(ui.text(".ack-bad"), "✗ Wed not acknowledged – send again");
    assert.equal(ui.draft("wednesday"), CHANGED);
    const before = texts(ui).length;
    await ui.send();
    assert.deepEqual(texts(ui).slice(before), [[textEntity("wednesday"), CHANGED]], "sent once more");
  });
  const without = (day, changes) => { const { [day]: _, ...rest } = week(changes); return rest; };
  test("not acknowledged while another day is being edited: both days are changed, no other one", async () => {
    const ui = await sent();
    report(ui, "pending");
    ui.day("sunday"); ui.enter(1, "t", "20");
    // max2mqtt reports the state first and removes the day afterwards
    report(ui, "not_acknowledged");
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.sendLabel(), "Send (Wed Sun)");
    assert.equal(ui.draft("wednesday"), CHANGED);
  });
  test("not acknowledged after the day was edited again: the newer draft stays", async () => {
    const ui = await sent();
    report(ui, "pending");
    ui.enter(1, "t", "23");
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), "17,06:00,23,22:00,17");
  });
  test("not acknowledged during an outage: the day is a draft again afterwards", async () => {
    const ui = await sent();
    report(ui, "pending");
    ui.update({ [ENTITY]: unavailable() });
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), CHANGED);
    assert.equal(ui.sendLabel(), "Send (Wed)");
  });
  test("discarding a day that was not acknowledged removes it for good", async () => {
    const ui = await sent();
    report(ui, "pending");
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    ui.discard();
    report(ui, "not_acknowledged", NOW + 6000, without("wednesday", { sunday: "19" }));
    assert.equal(ui.draft("wednesday"), "");
    assert.ok(!ui.sendable());
  });
  test("discarding another draft while waiting does not give up the day sent", async () => {
    const ui = await sent();
    report(ui, "pending");
    ui.day("sunday"); ui.enter(1, "t", "20"); ui.discard();
    assert.ok(!ui.sendable());
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.sendLabel(), "Send (Wed)");
  });
  test("once acknowledged or changed elsewhere, a removed day is no draft", async () => {
    for (const last of [(ui) => report(ui, "acknowledged"), (ui) => report(ui, "pending", NOW + 5000, week({ wednesday: "19" }))]) {
      const ui = await sent();
      report(ui, "pending");
      last(ui);
      ui.update({ [ENTITY]: climate(without("wednesday")) });
      assert.equal(ui.draft("wednesday"), "");
      assert.ok(!ui.sendable());
    }
  });
  test("acknowledged and removed in the same update: no draft either", async () => {
    const ui = await sent();
    report(ui, "pending");
    report(ui, "acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), "");
    assert.ok(!ui.sendable());
  });
  test("acknowledged and removed in the first report after sending: no draft; a newer edit stays", async () => {
    for (const edited of [false, true]) {
      const ui = await sent();
      if (edited) ui.enter(1, "t", "23");
      report(ui, "acknowledged", NOW + 5000, without("wednesday"));
      assert.equal(ui.draft("wednesday"), edited ? "17,06:00,23,22:00,17" : "");
      assert.equal(ui.sendable(), edited);
    }
  });
  test("put back to the old value before the thermostat reports the change: the old value is a draft and can be sent", async () => {
    const ui = await sent();
    ui.enter(1, "t", "21");
    assert.equal(ui.sendLabel(), "Send (Wed)");
    ui.update({ [ENTITY]: climate(week({ sunday: "19" })) });   // something else is reported first
    assert.equal(ui.draft("sunday"), "19");
    report(ui, "pending");
    assert.equal(ui.draft("wednesday"), WORK);
    assert.equal(ui.sendLabel(), "Send (Wed)");
    await ui.send();
    assert.deepEqual(texts(ui).map((x) => x[1]), [CHANGED, WORK]);
    // the thermostat does not answer: the day stays a draft
    report(ui, "pending", NOW + 6000, week());
    report(ui, "not_acknowledged", NOW + 7000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), WORK);
    assert.ok(ui.sendable());
  });
  test("put back and sent again before the first report: the late first report changes nothing", async () => {
    const ui = await sent();
    ui.enter(1, "t", "21"); await ui.send();
    ui.update({ [ENTITY]: climate(week({ sunday: "19" })) });
    report(ui, "pending");
    assert.equal(ui.draft("wednesday"), WORK);
    report(ui, "pending", NOW + 6000, week());
    assert.ok(!ui.sendable());
    report(ui, "not_acknowledged", NOW + 7000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), WORK);
  });
  test("put back and sent again, then changed elsewhere before the first report: not acknowledged, the day is a draft", async () => {
    const ui = await sent();
    ui.enter(1, "t", "21"); await ui.send();
    ui.update({ [ENTITY]: climate(week({ sunday: "19" })) });
    ui.update({ [ENTITY]: climate(week({ sunday: "19", wednesday: "19" })) });
    report(ui, "pending", NOW + 6000, week());
    report(ui, "not_acknowledged", NOW + 7000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), WORK);
  });
  test("put back, sent again and not acknowledged during an outage: the day is a draft again", async () => {
    const ui = await sent();
    ui.enter(1, "t", "21"); await ui.send();
    ui.update({ [ENTITY]: unavailable() });
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), WORK);
    assert.equal(ui.sendLabel(), "Send (Wed)");
    ui.discard();
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday", { sunday: "19" }));
    assert.ok(!ui.sendable(), "discarded once is enough");
  });
  test("discarding right after sending: the card follows the thermostat", async () => {
    const ui = await sent();
    ui.discard();
    assert.equal(ui.draft("wednesday"), WORK);
    assert.ok(!ui.sendable());
    report(ui, "acknowledged");
    assert.equal(ui.draft("wednesday"), CHANGED);
    assert.ok(!ui.sendable());
  });
  test("a day put back while the script refuses is no change", async () => {
    let answer;
    const ui = mount({ config: { send_script: "script.test_send" }, onCall: () => new Promise((r) => { answer = r; }) });
    ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
    ui.enter(1, "t", "21");
    answer({ response: { ok: false } }); await settle();
    assert.ok(!ui.sendable());
  });
  test("an acknowledgement from before sending does not count", async () => {
    const old = { wednesday: { state: "acknowledged", at: isoAt(NOW - 60000) } };
    const ui = await sent({ attributes: { programme_status: old } });
    ui.update({ [ENTITY]: climate(week({ wednesday: CHANGED }), { programme_status: old }) });
    report(ui, "not_acknowledged", NOW + 5000, without("wednesday"));
    assert.equal(ui.draft("wednesday"), CHANGED);
  });
  test("start programme not acknowledged: the whole week stays a draft", async () => {
    const ui = mount({ programme: null });
    ui.press('[data-act="start"]');
    await ui.send();
    ui.update({ [ENTITY]: climate(week(Object.fromEntries(DAYS.map((d) => [d, "17"])))) });
    assert.ok(!ui.sendable());
    ui.update({ [ENTITY]: climate() });
    assert.equal(ui.sendLabel(), "Send (Mon Tue Wed Thu Fri Sat Sun)");
    assert.deepEqual(DAYS.map(ui.draft), DAYS.map(() => "17"));
    ui.discard();
    assert.ok(ui.shown('[data-act="start"]'));
  });
});

describe("several thermostats in one room (sync_entities)", () => {
  const SECOND = "climate.test_second", RF2 = "00BB22";
  const second = (programme) => climate(programme, { friendly_name: "Test Second", device_rf_address: RF2 });
  const room = (programme2, options = {}) => mount({ config: { sync_entities: [SECOND], ...options.config }, states: { [ENTITY]: climate(week()), [SECOND]: programme2 }, ...options.more });
  test("both get the change", async () => {
    const ui = room(second(week()));
    ui.day("sunday"); ui.enter(1, "t", "20");
    await ui.send();
    assert.deepEqual(texts(ui), [RF, RF2].map((rf) => [textEntity("sunday", rf), "17,08:00,20,23:00,17"]));
    assert.match(ui.text(".msg"), /^Sent: Sun to 2 thermostats/);
  });
  test("a difference is shown and aligned; the main thermostat gets nothing", async () => {
    const ui = room(second(week({ monday: "19" })));
    assert.equal(ui.text(".sync"), "Applies to 2 thermostats (Room, Second) – differs: Second Mon (Send aligns them)");
    assert.equal(ui.sendLabel(), "Send (align)");
    await ui.send();
    assert.deepEqual(texts(ui), [[textEntity("monday", RF2), WORK]]);
  });
  test("the names of the thermostats are shown as text", async () => {
    const named = (programme, attributes) => climate(programme, { friendly_name: "Test <b>2</b>", device_rf_address: RF2, ...attributes });
    const ui = room(named(week({ monday: "19" })));
    assert.match(ui.text(".sync"), /\(Room, <b>2<\/b>\) – differs: <b>2<\/b> Mon/);
    await ui.send();
    ui.update({ [SECOND]: named(week(), { programme_status: { monday: { state: "not_acknowledged", at: isoAt(NOW + 5000) } } }) });
    assert.match(ui.text(".ack"), /not acknowledged/);
    assert.ok(!ui.shown(".sync b") && !ui.shown(".ack b"));
  });
  test("equal programmes: nothing to send", () => assert.ok(!room(second(week())).sendable()));
  test("the acknowledgement counts the thermostats", async () => {
    const ui = room(second(week()));
    ui.day("wednesday"); ui.enter(1, "t", "22");
    await ui.send();
    const ack = (state, rf, name) => climate(week({ wednesday: CHANGED }), { friendly_name: name, device_rf_address: rf, programme_status: { wednesday: { state, at: isoAt(NOW + 5000) } } });
    ui.update({ [ENTITY]: ack("acknowledged", RF, "Test Room"), [SECOND]: ack("pending", RF2, "Test Second") });
    assert.equal(ui.text(".ack"), "Acknowledgement: ⏳ Wed 1/2");
    ui.update({ [SECOND]: ack("not_acknowledged", RF2, "Test Second") });
    assert.equal(ui.text(".ack"), "Acknowledgement: ✗ Wed Second not acknowledged – send again");
    ui.update({ [SECOND]: ack("acknowledged", RF2, "Test Second") });
    assert.match(ui.text(".ack"), /^Thermostats have confirmed: ✓ Wed 2\/2 /);
  });
  test("only the main thermostat did not acknowledge: only it gets the day again", async () => {
    const ui = room(second(week()));
    ui.day("wednesday"); ui.enter(1, "t", "22");
    await ui.send();
    ui.update({ [ENTITY]: climate(week({ wednesday: CHANGED })), [SECOND]: second(week({ wednesday: CHANGED })) });
    const { wednesday, ...rest } = week();
    ui.update({ [ENTITY]: climate(rest) });
    const before = ui.calls.length;
    await ui.send();
    assert.deepEqual(texts(ui).slice(before), [[textEntity("wednesday"), CHANGED]]);
  });
  test("put back before both report the change: both get the old value", async () => {
    const ui = room(second(week()));
    ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
    ui.enter(1, "t", "21");
    const before = ui.calls.length;
    await ui.send();
    assert.deepEqual(texts(ui).slice(before), [RF, RF2].map((rf) => [textEntity("wednesday", rf), WORK]));
    ui.update({ [ENTITY]: climate(week({ wednesday: CHANGED })), [SECOND]: second(week({ wednesday: CHANGED })) });
    ui.update({ [ENTITY]: climate(week()), [SECOND]: second(week()) });
    assert.ok(!ui.sendable());
  });
  test("discarding right after sending to both: nothing is left to send", async () => {
    const ui = room(second(week()));
    ui.day("wednesday"); ui.enter(1, "t", "22"); await ui.send();
    ui.discard();
    assert.ok(!ui.sendable());
    ui.update({ [ENTITY]: climate(week({ wednesday: CHANGED })), [SECOND]: second(week({ wednesday: CHANGED })) });
    assert.ok(!ui.sendable());
  });
  test("only the second one did not acknowledge: only it gets the day again", async () => {
    const ui = room(second(week()));
    ui.day("wednesday"); ui.enter(1, "t", "22");
    await ui.send();
    const { wednesday, ...rest } = week();
    ui.update({ [ENTITY]: climate(week({ wednesday: CHANGED })), [SECOND]: second(rest) });
    const before = ui.calls.length;
    await ui.send();
    assert.deepEqual(texts(ui).slice(before), [[textEntity("wednesday", RF2), CHANGED]]);
  });
  test("all thermostats get what was shown when Send was pressed", async () => {
    // while the first one is being served, a day changes elsewhere and another one is removed
    const { tuesday, ...rest } = week({ monday: "15" });
    const ui = room(second(week({ monday: "19", tuesday: "19" })), { more: { onCall: (u, c) => c.data.entity_id === textEntity("sunday") && u.update({ [ENTITY]: climate(rest) }) } });
    ui.day("sunday"); ui.enter(1, "t", "20");
    await ui.send();
    assert.deepEqual(texts(ui).slice(1), [[textEntity("monday", RF2), WORK], [textEntity("tuesday", RF2), WORK], [textEntity("sunday", RF2), "17,08:00,20,23:00,17"]]);
  });
  test("an unavailable second thermostat: the first one gets the change, the error names the other", async () => {
    const ui = room(unavailable());
    ui.day("sunday"); ui.enter(1, "t", "20");
    await ui.send();
    assert.deepEqual(texts(ui), [[textEntity("sunday"), "17,08:00,20,23:00,17"]]);
    assert.equal(ui.text(".msg"), `Error: RF address of ${SECOND} unknown`);
  });
  test("a read-only card ignores sync_entities", () => assert.ok(!room(second(week({ monday: "19" })), { config: { readonly: true } }).shown(".sync")));
});
