// A very small DOM for the tests: only what the card uses (innerHTML, a few selectors, events, fields).
// No layout and no CSS – the tests check what is drawn, enabled and sent, not how it looks.

const VOID = new Set(["input", "br"]);
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => NAMED[n]);

class Text {
  constructor(text) { this.text = text; this.parent = null; }
  get textContent() { return this.text; }
}

export class Element {
  constructor(tag) {
    this.tag = tag; this.attrs = new Map(); this.children = []; this.parent = null; this.listeners = new Map();
    this.dataset = new Proxy({}, { get: (_, k) => this.attrs.get(`data-${String(k)}`), has: (_, k) => this.attrs.has(`data-${String(k)}`) });
    this.classList = {
      contains: (c) => this.classes.includes(c),
      toggle: (c, on = !this.classes.includes(c)) => { this.className = [...this.classes.filter((x) => x !== c), ...(on ? [c] : [])].join(" "); return on; },
    };
  }
  get className() { return this.attrs.get("class") || ""; }
  set className(v) { this.attrs.set("class", v); }
  get classes() { return this.className.split(/\s+/).filter(Boolean); }
  getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
  get disabled() { return this.attrs.has("disabled"); }
  get hidden() { return this.attrs.has("hidden"); }
  set hidden(v) { if (v) this.attrs.set("hidden", ""); else this.attrs.delete("hidden"); }

  // fields: what the user typed, otherwise the attribute (a select: the selected option)
  get value() {
    if (this._value !== undefined) return this._value;
    if (this.tag !== "select") return this.attrs.get("value") ?? "";
    const options = this.querySelectorAll("option");
    return (options.find((o) => o.attrs.has("selected")) || options[0]).value;
  }
  set value(v) { this._value = String(v); }

  get root() { let n = this; while (n.parent) n = n.parent; return n; }
  get isConnected() { return !!this.root.host; }
  focus() { this.root.focused = this; }
  // the user types: unlike a value set by a script, the browser reports it as "change" when the field is left
  type(text) { this.value = text; this._typed = true; }
  blur() {
    if (this.root.focused === this) this.root.focused = null;
    if (this._typed) { this._typed = false; this.fire("change"); }
    this.fire("blur");
  }
  get activeElement() { return this.focused && this.focused.root === this ? this.focused : null; }

  get textContent() { return this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.replace([new Text(String(v))]); }
  get innerHTML() { return this._html ?? ""; }
  set innerHTML(html) { this._html = html; this.replace(parse(html)); }
  replace(nodes) {
    for (const c of this.children) c.parent = null;
    this.children = nodes;
    for (const c of nodes) c.parent = this;
  }

  get descendants() { return this.children.flatMap((c) => (c instanceof Element ? [c, ...c.descendants] : [])); }
  querySelectorAll(selector) { return this.descendants.filter((e) => matches(e, selector.trim().split(/\s*(>)\s*|\s+/).filter(Boolean), this)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  get rows() { return this.querySelectorAll("tr"); }
  get cells() { return this.children.filter((c) => c instanceof Element && (c.tag === "td" || c.tag === "th")); }

  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  fire(type, props = {}) {
    const ev = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...props };
    for (const fn of [...(this.listeners.get(type) || [])]) fn(ev);
    return ev;
  }

  // svg: one drawing unit = one pixel
  createSVGPoint() { return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } }; }
  getScreenCTM() { return { inverse: () => null }; }
  setPointerCapture() {}
}

function matchesOne(e, simple) {
  const parts = simple.match(/^[a-z][\w-]*|\.[\w-]+|\[[^\]]+\]/gi) || [];
  if (parts.join("") !== simple) throw new Error(`selector not supported by the test DOM: ${simple}`);
  return parts.every((p) => {
    if (p[0] === ".") return e.classes.includes(p.slice(1));
    if (p[0] !== "[") return e.tag === p.toLowerCase();
    const [, name, value] = p.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
    return e.attrs.has(name) && (value === undefined || e.attrs.get(name) === value);
  });
}
function matches(e, chain, scope) {
  if (!matchesOne(e, chain[chain.length - 1])) return false;
  const rest = chain.slice(0, -1);
  if (!rest.length) return true;
  const direct = rest[rest.length - 1] === ">";
  if (direct) rest.pop();
  for (let p = e.parent; p && p !== scope; p = p.parent) {
    if (matches(p, rest, scope)) return true;
    if (direct) return false;
  }
  return false;
}

function parse(html) {
  const top = new Element("#top");
  const open = [top];
  const re = /<(\/?)([a-z][\w-]*)((?:[^>"]|"[^"]*")*)>/gi;
  const add = (node) => { const p = open[open.length - 1]; node.parent = p; p.children.push(node); };
  let at = 0, m;
  while ((m = re.exec(html))) {
    if (m.index > at) add(new Text(decode(html.slice(at, m.index))));
    at = re.lastIndex;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      // like a browser: an end tag also closes the elements left open inside, one without a start tag is ignored
      const i = open.findLastIndex((e) => e.tag === tag);
      if (i > 0) open.length = i;
      continue;
    }
    const el = new Element(tag);
    for (const [, name, value] of m[3].matchAll(/([^\s="/]+)(?:="([^"]*)")?/g)) el.attrs.set(name, decode(value ?? ""));
    add(el);
    if (!VOID.has(tag) && !m[3].endsWith("/")) open.push(el);
  }
  if (at < html.length) add(new Text(decode(html.slice(at))));
  return top.children;
}

export class HTMLElement {
  attachShadow() { this.shadowRoot = new Element("#shadow"); this.shadowRoot.host = this; return this.shadowRoot; }
}
