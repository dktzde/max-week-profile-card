// Plays every order in which a day can be edited, put back, sent, received, acknowledged, not acknowledged, changed elsewhere,
// reported and discarded, against a small model of max2mqtt, and checks two rules: no change of the user gets lost, and
// nothing the user did not change is sent. ORDERS=<n> sets the length of the orders (default 5).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENTITY, NOW, climate, mount, unavailable, week } from "./card.mjs";

const LENGTH = Number(process.env.ORDERS || 5);
const DAY = "wednesday", OTHER = "sunday", OLD = "21";

// max2mqtt: shows a day as soon as it arrives, skips unchanged days, forgets a day that is not acknowledged
class Bridge {
  constructor() { this.days = week({ [DAY]: OLD, [OTHER]: OLD }); this.v = { [DAY]: OLD, [OTHER]: OLD }; this.status = {}; this.queue = []; this.pending = false; this.clock = 0; }
  set(day, value) { this.v[day] = value; this.changed = true; }
  mark(state) { this.status = { [DAY]: { state, at: new Date(NOW + 1000 * ++this.clock).toISOString() } }; this.changed = true; }
  deliver() { const v = this.queue.shift(); if (v === this.v[DAY]) return; this.set(DAY, v); this.mark("pending"); this.pending = true; }
  ack() { this.pending = false; this.mark("acknowledged"); }
  unack() { this.pending = false; this.mark("not_acknowledged"); this.set(DAY, undefined); }
  elsewhere() { this.set(DAY, "19"); this.pending = false; this.mark("acknowledged"); }
  state() {
    const { [DAY]: a, [OTHER]: b, ...rest } = this.days, at = (d) => (this.v[d] ? { [d]: [{ temp: Number(this.v[d]), until: "24:00" }] } : {});
    this.changed = false;
    return climate({ ...rest, ...at(DAY), ...at(OTHER) }, { programme_status: this.status });
  }
}

const ui = mount();
const { card, page } = ui;
card._render = card._renderSvg = () => {};   // only the logic, thousands of times

function start() {
  const b = new Bridge();
  card.setConfig({ entity: ENTITY });
  ui.calls.length = 0;
  ui.update({ [ENTITY]: b.state() });
  card._grp = null; card._day = DAY; card._busy = false;
  // want: what the user set last (null: nothing, or discarded), before: the same before unsent edits; own: the value the
  // user started from – setting it again takes the edit back; last: value sent last; way: is it still on its way?
  return { b, want: null, before: null, own: OLD, last: null, way: false, calls: 0, away: false };
}
const draft = () => (card._prog ? ui.draft(DAY) : null);   // null: unavailable and nothing edited
const dirty = () => [...card._dirtyDays()];
const OPS = {
  edit: { can: () => card._prog && draft() !== "22", run: (m) => edit(m, "22") },
  back: { can: () => card._prog && draft() !== OLD, run: (m) => edit(m, OLD) },
  // not the same value again before it is reported: that only helps if a message was lost, and here none gets lost
  send: { can: (m) => dirty().length > 0 && !m.away && !(m.way && m.last === draft()), async run(m) {
    assert.deepEqual(dirty(), [DAY], "only the edited day is sent");
    const shown = draft();
    card._send();
    for (let i = 0; i < 8; i++) await null;
    assert.ok(!card._busy);
    assert.deepEqual(ui.calls.slice(m.calls).map((c) => c.data.value), [shown]);
    m.calls = ui.calls.length; m.b.queue.push(shown); m.last = shown; m.want = m.before = { v: shown, sent: true }; m.own = shown; m.way = true;
  } },
  deliver: { can: (m) => m.b.queue.length > 0, run: (m) => m.b.deliver() },
  ack: { can: (m) => m.b.pending, run: (m) => m.b.ack() },
  unack: { can: (m) => m.b.pending, run: (m) => m.b.unack() },
  elsewhere: { can: (m) => m.b.v[DAY] !== "19", run: (m) => m.b.elsewhere() },
  other: { can: (m) => m.b.v[OTHER] === OLD, run: (m) => m.b.set(OTHER, "18") },
  report: { can: (m) => m.b.changed || m.away, run: report },
  outage: { can: (m) => !m.away, run: (m) => { ui.update({ [ENTITY]: unavailable() }); m.away = true; } },
  discard: { can: () => dirty().length > 0, run: (m) => { card._discard(); m.want = m.before = null; m.own = draft(); } },
};
function edit(m, value) {
  card._prog[DAY] = [{ t: Number(value), e: 1440 }];
  card._changed();
  m.want = value === m.own ? m.before : { v: value, sent: false };
}
function report(m) {
  ui.update({ [ENTITY]: m.b.state() });
  m.away = false;
  assert.equal(ui.draft(OTHER), m.b.v[OTHER], "the other day follows");
  if (!m.b.queue.length) m.way = false;
  if (!m.way || !m.want) m.own = m.b.v[DAY] ?? "";
  // the thermostat has what the user wants: nothing left to send
  if (!m.way && m.want && m.want.v === m.b.v[DAY]) m.want = m.before = { v: m.want.v, sent: true };
}

function check(m) {
  if (m.want && !m.want.sent) assert.equal(draft(), m.want.v, "an unsent change is lost");
  assert.ok(!dirty().includes(OTHER), "the other day counts as changed");
}
// nothing on its way any more: the card shows the state of max2mqtt or a change of the user that can be sent
function settled(m) {
  const at = m.b.v[DAY] ?? "", shown = draft();
  check(m);
  assert.equal(dirty().includes(DAY), shown !== at, `shown ${shown}, reported ${at}`);
  if (shown !== at) assert.equal(shown, m.want ? m.want.v : m.last, "a draft the user did not make");
  if (m.want && !at) assert.equal(shown, m.want.v, "a day not acknowledged is lost");
}

async function play(order) {
  const m = start();
  for (const name of order) { await OPS[name].run(m); check(m); }
  const next = Object.keys(OPS).filter((n) => OPS[n].can(m));
  while (m.b.queue.length) m.b.deliver();
  report(m); settled(m);
  if (m.b.pending) { m.b.unack(); report(m); settled(m); }
  return next;
}

test(`every order of up to ${LENGTH} steps`, async () => {
  let n = 0, orders = [[]];
  for (let k = 0; k <= LENGTH; k++) {
    const longer = [];
    for (const order of orders) {
      try { for (const next of await play(order)) if (k < LENGTH) longer.push([...order, next]); } catch (e) { throw new Error(`${order.join(", ")}: ${e.message}`, { cause: e }); }
      n++;
    }
    orders = longer;
  }
  assert.ok(n > 1000, `${n} orders`);
  if (process.env.ORDERS) console.log(`${n} orders`);
});
