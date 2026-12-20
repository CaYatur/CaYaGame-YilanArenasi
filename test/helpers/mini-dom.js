/*
 * Arayüz duman testi için çok küçük bir DOM. Yalnız oyunun kullandığı kadarını taklit eder:
 * HTML ayrıştırma (oyunun kendi işaretlemesi), basit seçiciler, olaylar (kabarcıklanarak), sınıflar, data-*.
 * Gerçek tarayıcının yerini tutmaz; amaç arayüz kodundaki çalışma zamanı hatalarını yakalamaktır.
 */
const VOID = new Set(['img', 'input', 'meta', 'link', 'br', 'hr', 'path', 'circle', 'rect', 'line', 'stop', 'source']);

class Node {
  constructor(doc) { this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  appendChild(n) { if (n.parentNode) n.remove(); n.parentNode = this; this.childNodes.push(n); return n; }
  remove() { const p = this.parentNode; if (p) { p.childNodes = p.childNodes.filter((c) => c !== this); this.parentNode = null; } }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(this.ownerDocument, String(v))); }
}
class Text extends Node {
  constructor(doc, data) { super(doc); this.data = data; this.nodeType = 3; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

function parseSel(sel) {
  return sel.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const part = { tag: null, id: null, classes: [], attrs: [] };
    const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g; let m;
    while ((m = re.exec(s))) {
      if (m[1]) part.tag = m[1].toLowerCase(); else if (m[2]) part.id = m[2]; else if (m[3]) part.classes.push(m[3]); else part.attrs.push([m[4], m[5]]);
    }
    return part;
  });
}
function matches(el, parts) {
  return parts.some((p) => (!p.tag || el.tagName.toLowerCase() === p.tag) && (!p.id || el.id === p.id)
    && p.classes.every((c) => el.classList.contains(c)) && p.attrs.every(([a, v]) => el.hasAttribute(a) && (v === undefined || el.getAttribute(a) === v)));
}

class Element extends Node {
  constructor(doc, tag) {
    super(doc); this.tagName = tag.toUpperCase(); this.nodeType = 1; this.attributes = new Map(); this.listeners = {};
    const self = this;
    this.style = { setProperty(k, v) { this[k] = v; }, getPropertyValue(k) { return this[k] || ''; } };
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add: (...cs) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); self.className = [...s].join(' '); },
      remove: (...cs) => { self.className = self.className.split(/\s+/).filter((c) => c && !cs.includes(c)).join(' '); },
      toggle: (c, force) => { const on = force === undefined ? !self.classList.contains(c) : Boolean(force); if (on) self.classList.add(c); else self.classList.remove(c); return on; },
    };
    this.dataset = new Proxy({}, {
      get: (_, k) => self.getAttribute('data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())) ?? undefined,
      set: (_, k, v) => { self.setAttribute('data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v)); return true; },
    });
    this.value = ''; this.disabled = false; this.tabIndex = -1;
  }
  get id() { return this.getAttribute('id') || ''; } set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') || ''; } set className(v) { this.setAttribute('class', v); }
  get hidden() { return this.hasAttribute('hidden'); } set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  get src() { return this.getAttribute('src') || ''; } set src(v) { this.setAttribute('src', v); }
  get title() { return this.getAttribute('title') || ''; } set title(v) { this.setAttribute('title', v); }
  get type() { return this.getAttribute('type') || ''; } set type(v) { this.setAttribute('type', v); }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get previousElementSibling() { const s = this.parentNode ? this.parentNode.children : []; const i = s.indexOf(this); return i > 0 ? s[i - 1] : null; }
  getAttribute(a) { return this.attributes.has(a) ? this.attributes.get(a) : null; }
  setAttribute(a, v) { this.attributes.set(a, String(v)); if (a === 'value') this.value = String(v); }
  removeAttribute(a) { this.attributes.delete(a); }
  hasAttribute(a) { return this.attributes.has(a); }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; parseInto(this, String(html)); }
  querySelectorAll(sel) { const parts = parseSel(sel); const out = []; const walk = (n) => { for (const c of n.children) { if (matches(c, parts)) out.push(c); walk(c); } }; walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { const parts = parseSel(sel); let n = this; while (n && n.nodeType === 1) { if (matches(n, parts)) return n; n = n.parentNode; } return null; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); }
  dispatchEvent(ev) {
    ev.target = ev.target || this; let n = this;
    while (n && !ev._stop) { (n.listeners && n.listeners[ev.type] || []).slice().forEach((f) => f.call(n, ev)); n = n.parentNode || (n === this.ownerDocument ? null : null); }
    return !ev.defaultPrevented;
  }
  click() { if (this.disabled) return; this.dispatchEvent(makeEvent('click')); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }; }
  get clientWidth() { return 400; } get clientHeight() { return 400; }
  getContext() { if (!this._ctx) this._ctx = fakeContext(this); return this._ctx; }
}

/** Tuval çizim bağlamı taklidi: her çağrıyı kabul eder, sayar; ölçü ve gradyan nesneleri döner. */
export function fakeContext(canvas) {
  const calls = { count: 0 };
  const grad = { addColorStop() {} };
  const target = { canvas, calls };
  return new Proxy(target, {
    get(o, k) {
      if (k in o) return o[k];
      if (k === 'measureText') return (t) => ({ width: String(t).length * 7 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return (...args) => { calls.count++; for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) calls.nan = (calls.nan || 0) + 1; };
    },
    set(o, k, v) { o[k] = v; return true; },
  });
}

export function makeEvent(type, extra = {}) {
  return { type, defaultPrevented: false, _stop: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stop = true; }, ...extra };
}

function serialize(n) {
  if (n.nodeType === 3) return n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const attrs = [...n.attributes].map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('');
  const tag = n.tagName.toLowerCase();
  return VOID.has(tag) && !n.childNodes.length ? `<${tag}${attrs}/>` : `<${tag}${attrs}>${n.childNodes.map(serialize).join('')}</${tag}>`;
}
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

function parseInto(root, html) {
  const doc = root.ownerDocument; const stack = [root]; let i = 0;
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<!doctype[^>]*>/i, '');
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { const t = html.slice(i); if (t.trim() || stack.length > 1) stack[stack.length - 1].appendChild(new Text(doc, decode(t))); break; }
    if (lt > i) { const t = html.slice(i, lt); stack[stack.length - 1].appendChild(new Text(doc, decode(t))); }
    const gt = html.indexOf('>', lt);
    const raw = html.slice(lt + 1, gt);
    i = gt + 1;
    if (raw.startsWith('/')) { const tag = raw.slice(1).trim().toLowerCase(); for (let k = stack.length - 1; k > 0; k--) if (stack[k].tagName.toLowerCase() === tag) { stack.length = k; break; } continue; }
    const selfClose = raw.endsWith('/');
    const body = selfClose ? raw.slice(0, -1) : raw;
    const tag = body.match(/^([\w-]+)/)[1];
    const el = doc.createElement(tag);
    const re = /([\w:-]+)(?:="([^"]*)")?/g; let m; re.lastIndex = tag.length;
    while ((m = re.exec(body))) el.setAttribute(m[1], m[2] === undefined ? '' : decode(m[2]));
    stack[stack.length - 1].appendChild(el);
    if (tag === 'script' || tag === 'style') { const end = html.indexOf(`</${tag}>`, i); el.appendChild(new Text(doc, html.slice(i, end))); i = end + tag.length + 3; continue; }
    if (!selfClose && !VOID.has(tag.toLowerCase())) stack.push(el);
  }
}

export function createDocument(html) {
  const doc = { listeners: {}, activeElement: null, title: '' };
  doc.createElement = (t) => new Element(doc, t);
  doc.createElementNS = (_, t) => new Element(doc, t);
  doc.createTextNode = (s) => new Text(doc, s);
  const rootHolder = new Element(doc, '#root');
  parseInto(rootHolder, html);
  doc.documentElement = rootHolder.children.find((c) => c.tagName === 'HTML') || rootHolder;
  doc.documentElement.parentNode = null;
  doc.head = doc.documentElement.querySelector('head');
  doc.body = doc.documentElement.querySelector('body');
  doc.getElementById = (id) => doc.documentElement.querySelector('#' + id);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.contains = (n) => doc.documentElement.contains(n);
  doc.addEventListener = (t, fn) => { (doc.listeners[t] = doc.listeners[t] || []).push(fn); };
  doc.removeEventListener = () => {};
  doc.dispatch = (ev) => (doc.listeners[ev.type] || []).forEach((f) => f(ev));
  // olaylar belgeye kadar kabarsın
  const origDispatch = Element.prototype.dispatchEvent;
  Element.prototype.dispatchEvent = function (ev) { const r = origDispatch.call(this, ev); if (!ev._stop && doc.documentElement.contains(this)) doc.dispatch(ev); return r; };
  return doc;
}
