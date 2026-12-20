/*
 * CaYaGame SDK yükleyici.
 * 1) game.cayadev.com'da: /sdk/v1/cayagame.js
 * 2) yerel geliştirme: vendor/cayagame.js (isteğe bağlı kopya, depoya girmez)
 * 3) https://game.cayadev.com/sdk/v1/cayagame.js (SDK'nın tek başına kipi: misafir, yerel kayıt, sekmeler arası oda)
 * 4) hiçbiri yüklenemezse: oyunun kendi küçük çevrim dışı yedeği (yalnız tek cihazda oyun)
 */
const SOURCES = ['/sdk/v1/cayagame.js', 'vendor/cayagame.js', 'https://game.cayadev.com/sdk/v1/cayagame.js'];

function inject(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    const t = setTimeout(() => { s.remove(); reject(new Error('timeout')); }, 6000);
    s.onload = () => { clearTimeout(t); resolve(); };
    s.onerror = () => { clearTimeout(t); s.remove(); reject(new Error('load')); };
    document.head.appendChild(s);
  });
}

export async function loadSdk() {
  if (window.CaYaGame) return window.CaYaGame;
  const params = new URLSearchParams(location.search);
  if (params.get('sdk') !== 'offline' && window.YILAN_SDK !== 'offline') {
    for (const src of SOURCES) {
      try { await inject(src); if (window.CaYaGame) return window.CaYaGame; } catch (_) { /* sıradaki */ }
    }
  }
  return offlineSdk();
}

// ---------------------------------------------------------------- çevrim dışı yedek
function format(msg, vars, lang, hash) {
  let out = ''; let i = 0;
  const close = (j) => { let d = 0; for (; j < msg.length; j++) { if (msg[j] === '{') d++; else if (msg[j] === '}' && --d === 0) return j; } return -1; };
  while (i < msg.length) {
    const ch = msg[i];
    if (ch === '#' && hash !== undefined) { out += new Intl.NumberFormat(lang).format(hash); i++; continue; }
    if (ch !== '{') { out += ch; i++; continue; }
    const end = close(i); if (end < 0) { out += msg.slice(i); break; }
    const inner = msg.slice(i + 1, end); i = end + 1;
    const parts = inner.split(','); const name = parts[0].trim(); const v = vars ? vars[name] : undefined;
    if (parts.length === 1) { out += v === undefined ? '{' + name + '}' : String(v); continue; }
    const type = parts[1].trim();
    if (type === 'number') { out += new Intl.NumberFormat(lang).format(v); continue; }
    if (type === 'plural' || type === 'select') {
      const body = inner.slice(inner.indexOf(',', inner.indexOf(',') + 1) + 1);
      const opts = {}; const re = /\s*(=?[\w-]+)\s*\{/g; let m;
      while ((m = re.exec(body))) { let d = 1; let j = re.lastIndex; for (; j < body.length && d; j++) { if (body[j] === '{') d++; else if (body[j] === '}') d--; } opts[m[1]] = body.slice(re.lastIndex, j - 1); re.lastIndex = j; }
      let pickKey = 'other';
      if (type === 'plural') { const n = Number(v); pickKey = opts['=' + n] !== undefined ? '=' + n : (() => { try { return new Intl.PluralRules(lang).select(n); } catch (_) { return 'other'; } })(); }
      else pickKey = opts[String(v)] !== undefined ? String(v) : 'other';
      const txt = opts[pickKey] !== undefined ? opts[pickKey] : opts.other || '';
      out += format(txt, vars, lang, type === 'plural' ? Number(v) : hash);
      continue;
    }
    out += v === undefined ? '' : String(v);
  }
  return out;
}
function flatten(o, p = '', out = {}) {
  for (const [k, v] of Object.entries(o || {})) { const key = p ? p + '.' + k : k; if (typeof v === 'string') out[key] = v; else if (v && typeof v === 'object') flatten(v, key, out); }
  return out;
}

function offlineSdk() {
  const ls = (() => { try { const s = window.localStorage; s.setItem('__x', '1'); s.removeItem('__x'); return s; } catch (_) { return null; } })();
  const KEY = 'yilan:offline';
  let store = {}; try { store = JSON.parse((ls && ls.getItem(KEY)) || '{}'); } catch (_) { store = {}; }
  const persist = () => { try { if (ls) ls.setItem(KEY, JSON.stringify(store)); } catch (_) { /* */ } };
  const listeners = {};
  const emit = (ev, d) => (listeners[ev] || []).forEach((f) => { try { f(d); } catch (e) { console.error(e); } });
  const st = { lang: 'en', chain: ['en'], supported: ['en'], def: 'en', files: null, messages: {} };
  const player = { id: store.pid || (store.pid = 'off' + Math.random().toString(36).slice(2, 10)), name: store.name || null };
  async function loadLang(l) {
    if (st.messages[l] || !st.files) return;
    try { const r = await fetch(st.files.replace('{lang}', l)); st.messages[l] = r.ok ? flatten(await r.json()) : {}; } catch (_) { st.messages[l] = {}; }
  }
  function chainFor(l) { const c = [l]; if (l !== 'en' && st.supported.includes('en')) c.push('en'); if (!c.includes(st.def)) c.push(st.def); return c; }
  const i18n = {
    get lang() { return st.lang; }, get dir() { return 'ltr'; }, get languages() { return st.supported.slice(); },
    name(tag) { try { return new Intl.DisplayNames([tag], { type: 'language' }).of(tag); } catch (_) { return tag; } },
    t(key, vars) { for (const l of st.chain) { const m = st.messages[l]; if (m && typeof m[key] === 'string') return format(m[key], vars, l); } return key; },
    number(n, o) { return new Intl.NumberFormat(st.lang, o).format(n); },
    async set(l) { if (!st.supported.includes(l)) return st.lang; st.lang = l; st.chain = chainFor(l); await Promise.all(st.chain.map(loadLang)); store.lang = l; persist(); document.documentElement.lang = l; i18n.apply(); emit('lang', l); return l; },
    apply(root = document) {
      root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = i18n.t(el.getAttribute('data-i18n')); });
      root.querySelectorAll('[data-i18n-attr]').forEach((el) => el.getAttribute('data-i18n-attr').split(';').forEach((p) => { const [a, k] = p.split(':'); if (a && k) el.setAttribute(a.trim(), i18n.t(k.trim())); }));
    },
  };
  const notInRoom = () => Promise.reject(Object.assign(new Error('OFFLINE'), { code: 'OFFLINE' }));
  const api = {
    version: 'offline', env: 'offline',
    async init(opts = {}) {
      const L = opts.languages || { default: 'en', supported: ['en'] };
      st.supported = L.supported; st.def = L.default; st.files = L.files || null;
      const want = [new URLSearchParams(location.search).get('lang'), store.lang, ...(navigator.languages || [navigator.language])].filter(Boolean);
      let lang = null;
      for (const w of want) { const base = String(w).toLowerCase().split('-')[0]; const hit = st.supported.find((s) => s.toLowerCase() === base); if (hit) { lang = hit; break; } }
      st.lang = lang || (st.supported.includes('en') ? 'en' : st.def); st.chain = chainFor(st.lang);
      await Promise.all(st.chain.map(loadLang));
      document.documentElement.lang = st.lang;
      return api.context;
    },
    ready() { return Promise.resolve(true); },
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter((f) => f !== fn); }; },
    get context() { return { env: 'offline', player: { ...player } }; },
    t: (k, v) => i18n.t(k, v), i18n,
    player: {
      get id() { return player.id; }, get name() { return player.name; }, get avatar() { return null; }, get guest() { return true; }, get signedIn() { return false; },
      avatarOr: (f) => f,
      async setName(n) { n = String(n || '').trim().slice(0, 24); if (n.length < 2) throw Object.assign(new Error('BAD_NAME'), { code: 'BAD_NAME' }); player.name = n; store.name = n; persist(); emit('player', { ...player }); return { ...player }; },
    },
    storage: { get: (k, f) => (k in store ? store[k] : f), set: async (k, v) => { store[k] = v; persist(); }, remove: async (k) => { delete store[k]; persist(); }, keys: () => Object.keys(store) },
    save: {
      load: async (slot = 'default') => ({ data: store['save:' + slot] === undefined ? null : store['save:' + slot], local: true }),
      store: async (slot, data) => { store['save:' + slot] = data; persist(); return { ok: true, local: true }; },
      list: async () => ({ slots: [] }), remove: async (slot) => { delete store['save:' + slot]; persist(); },
    },
    scores: {
      submit: async (b, s) => { const k = 'score:' + b; const prev = store[k]; const imp = prev === undefined || s > prev; if (imp) { store[k] = s; persist(); } return { improved: imp, best: imp ? s : prev, rank: null, local: true }; },
      top: async () => ({ top: [], me: null, local: true }),
    },
    achievements: { unlock: async (id) => { const isNew = !store['ach:' + id]; store['ach:' + id] = Date.now(); persist(); return { ok: true, new: isNew, local: true }; }, list: async () => ({ unlocked: [] }) },
    ui: { signIn: async () => false, toast: async () => true, lobby: notInRoom, fullscreen: async (on) => { try { if (on !== false) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); } catch (_) { /* */ } } },
    rooms: {
      inRoom: false, info: null, code: null, me: player.id, isHost: false, hostId: null, players: [], state: {},
      openLobby: notInRoom, quickJoin: notInRoom, create: notInRoom, join: notInRoom, leave: async () => true, send: notInRoom, setState: notInRoom, setMyState: notInRoom, report: async () => ({ ok: true, local: true }),
    },
  };
  return api;
}
