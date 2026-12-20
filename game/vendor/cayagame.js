/*!
 * CaYaGame SDK v1: game.cayadev.com oyunları için.
 * <script src="https://game.cayadev.com/sdk/v1/cayagame.js"></script>
 *
 * Oyun game.cayadev.com'da açılınca site ile konuşur (oyuncu, dil, odalar, skor, kayıt).
 * Tek başına açılınca (yerelde geliştirirken) "standalone" kipinde çalışır: misafir oyuncu,
 * yerel kayıt ve aynı tarayıcının sekmeleri arasında çalışan bir deneme odası.
 * Belgeler: https://game.cayadev.com/tr/docs#sdk
 */
(function (global, factory) {
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.CaYaGame = api;
})(typeof window !== 'undefined' ? window : globalThis, function (window) {
  'use strict';

  var VERSION = '1.0.3';
  var listeners = {};
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { off(ev, fn); }; }
  function off(ev, fn) { listeners[ev] = (listeners[ev] || []).filter(function (f) { return f !== fn; }); }
  function emit(ev, data) { (listeners[ev] || []).slice().forEach(function (f) { try { f(data); } catch (e) { console.error('[CaYaGame]', e); } }); }

  // ------------------------------------------------------------- mesaj biçimi
  /** ICU benzeri biçim: {ad}, {n, number}, {n, plural, one {# taş} other {# taş}}, {c, select, a {..} other {..}}, {d, date} */
  function parseArgs(src, i) {
    // src[i] === '{' iken eşleşen '}' bulur
    var depth = 0;
    for (var j = i; j < src.length; j++) {
      var ch = src[j];
      if (ch === "'" && src[j + 1] === '{') { j++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return j; }
    }
    return -1;
  }
  function splitOptions(body) {
    var out = {}; var i = 0;
    while (i < body.length) {
      while (i < body.length && /\s/.test(body[i])) i++;
      var start = i;
      while (i < body.length && body[i] !== '{' && !/\s/.test(body[i])) i++;
      var key = body.slice(start, i);
      while (i < body.length && /\s/.test(body[i])) i++;
      if (body[i] !== '{') break;
      var end = parseArgs(body, i);
      if (end < 0) break;
      out[key] = body.slice(i + 1, end);
      i = end + 1;
    }
    return out;
  }
  function formatMessage(msg, vars, lang, hashValue) {
    vars = vars || {};
    var out = ''; var i = 0;
    while (i < msg.length) {
      var ch = msg[i];
      if (ch === '#' && hashValue !== undefined) { out += fmtNumber(hashValue, lang); i++; continue; }
      if (ch !== '{') { out += ch; i++; continue; }
      var end = parseArgs(msg, i);
      if (end < 0) { out += msg.slice(i); break; }
      var inner = msg.slice(i + 1, end);
      i = end + 1;
      var c1 = inner.indexOf(',');
      var name = (c1 < 0 ? inner : inner.slice(0, c1)).trim();
      var v = vars[name];
      if (c1 < 0) { out += v === undefined || v === null ? '{' + name + '}' : String(v); continue; }
      var rest = inner.slice(c1 + 1);
      var c2 = rest.indexOf(',');
      var type = (c2 < 0 ? rest : rest.slice(0, c2)).trim();
      var body = c2 < 0 ? '' : rest.slice(c2 + 1);
      if (type === 'number') { out += fmtNumber(v, lang); continue; }
      if (type === 'date') { out += fmtDate(v, lang); continue; }
      if (type === 'plural') {
        var opts = splitOptions(body); var n = Number(v);
        var pick = opts['=' + n];
        if (pick === undefined) { var cat = 'other'; try { cat = new Intl.PluralRules(lang).select(n); } catch (e) { /* */ } pick = opts[cat] !== undefined ? opts[cat] : opts.other; }
        out += pick === undefined ? String(v) : formatMessage(pick, vars, lang, n);
        continue;
      }
      if (type === 'select') {
        var so = splitOptions(body); var s = so[String(v)] !== undefined ? so[String(v)] : so.other;
        out += s === undefined ? String(v) : formatMessage(s, vars, lang, hashValue);
        continue;
      }
      out += v === undefined ? '' : String(v);
    }
    return out;
  }
  function fmtNumber(n, lang, opts) { try { return new Intl.NumberFormat(lang, opts).format(n); } catch (e) { return String(n); } }
  function fmtDate(d, lang, opts) { try { return new Intl.DateTimeFormat(lang, opts || { dateStyle: 'medium' }).format(d instanceof Date ? d : new Date(d)); } catch (e) { return String(d); } }
  var RTL = ['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb'];
  function dirOf(tag) { return RTL.indexOf(String(tag || '').split('-')[0].toLowerCase()) >= 0 ? 'rtl' : 'ltr'; }

  /** İç içe JSON'u düzleştirir: {"menu":{"play":"Oyna"}} -> {"menu.play":"Oyna"} */
  function flatten(obj, prefix, out) {
    out = out || {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(function (k) {
      var key = prefix ? prefix + '.' + k : k; var v = obj[k];
      if (typeof v === 'string') out[key] = v; else if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    });
    return out;
  }

  // ------------------------------------------------------------ dil eşleme
  function canonical(tag) {
    if (typeof tag !== 'string' || !/^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,3}$/i.test(tag.trim())) return null;
    return tag.trim().replace(/_/g, '-').split('-').map(function (p, i) {
      if (i === 0) return p.toLowerCase();
      if (p.length === 4) return p[0].toUpperCase() + p.slice(1).toLowerCase();
      if (p.length === 2 || /^\d{3}$/.test(p)) return p.toUpperCase();
      return p.toLowerCase();
    }).join('-');
  }
  function matchLang(want, supported) {
    var parts = want.split('-');
    for (var i = parts.length; i > 0; i--) {
      var t = parts.slice(0, i).join('-').toLowerCase();
      for (var k = 0; k < supported.length; k++) if (supported[k].toLowerCase() === t) return supported[k];
    }
    var base = parts[0].toLowerCase();
    for (var m = 0; m < supported.length; m++) if (supported[m].split('-')[0].toLowerCase() === base) return supported[m];
    return null;
  }
  function pickLang(supported, def, wanted) {
    var lang = null;
    for (var i = 0; i < wanted.length && !lang; i++) { var c = canonical(wanted[i]); if (c) lang = matchLang(c, supported); }
    if (!lang && supported.indexOf('en') >= 0) lang = 'en';
    return lang || def || supported[0] || 'en';
  }
  function chainFor(lang, supported, def) {
    var out = [lang]; var parts = lang.split('-');
    for (var i = parts.length - 1; i > 0; i--) { var t = matchLang(parts.slice(0, i).join('-'), supported); if (t && out.indexOf(t) < 0 && t.split('-').length === i) out.push(t); }
    if (supported.indexOf('en') >= 0 && out.indexOf('en') < 0) out.push('en');
    if (def && out.indexOf(def) < 0) out.push(def);
    return out;
  }

  // ------------------------------------------------------------ köprü
  var inHub = false;
  var pending = {}; var seq = 0;
  var parentWin = window.parent && window.parent !== window ? window.parent : null;

  function call(method, args) {
    if (!inHub) return standalone(method, args || {});
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      parentWin.postMessage({ cg: 1, id: id, m: method, a: args || {} }, '*');
    });
  }
  function onMessage(e) {
    if (!parentWin || e.source !== parentWin) return;
    var d = e.data;
    if (!d || d.cg !== 1) return;
    if (d.re !== undefined) {
      var p = pending[d.re]; if (!p) return;
      delete pending[d.re];
      if (d.ok) p.resolve(d.v); else { var err = new Error(d.e || 'ERROR'); err.code = d.e; p.reject(err); }
      return;
    }
    if (d.ev) handleEvent(d.ev, d.d);
  }
  if (typeof window.addEventListener === 'function') window.addEventListener('message', onMessage);

  // ------------------------------------------------------------ durum
  var state = {
    ready: false, env: 'standalone', player: null, game: null,
    i18n: { lang: 'en', chain: ['en'], supported: ['en'], def: 'en', messages: {}, names: {} },
    storage: {}, features: {}, multiplayer: { mode: 'none' },
  };
  var room = { joined: false, info: null, me: null, hostId: null, players: [], state: {} };

  function setRoom(v) {
    room.joined = true; room.info = v; room.me = v.you || room.me; room.hostId = v.hostId;
    room.players = (v.players || []).slice(); room.state = v.state || {};
  }
  function handleEvent(ev, d) {
    switch (ev) {
      case 'lang': applyLang(d); emit('lang', i18n.lang); break;
      case 'player': state.player = d; emit('player', d); break;
      case 'room.joined': setRoom(d); emit('room', rooms.info); break;
      case 'room.sync': {
        var prevHost = room.hostId;
        setRoom(d);
        emit('room-sync', rooms.info);
        if (prevHost && d.hostId && prevHost !== d.hostId) emit('host', d.hostId);
        break;
      }
      case 'room.player': {
        var p = d.player; var idx = -1;
        room.players.forEach(function (x, i) { if (x.id === p.id) idx = i; });
        if (d.event === 'leave') { if (idx >= 0) room.players.splice(idx, 1); emit('player-leave', p); }
        else if (idx >= 0) {
          room.players[idx] = Object.assign({}, room.players[idx], p);
          emit(d.event === 'join' || d.event === 'reconnect' ? 'player-join' : 'player-update', room.players[idx]);
          if (d.event === 'disconnect') emit('player-disconnect', room.players[idx]);
          else if (d.event === 'reconnect') emit('player-reconnect', room.players[idx]);
        } else {
          room.players.push(p);
          emit('player-join', p);
          if (d.event === 'reconnect') emit('player-reconnect', p);
        }
        break;
      }
      case 'room.host': room.hostId = d.hostId; emit('host', d.hostId); break;
      case 'room.state': if (d.value === null) delete room.state[d.key]; else room.state[d.key] = d.value; emit('state', { key: d.key, value: d.value, by: d.by }); break;
      case 'room.msg': emit('message', { from: d.from, data: d.data }); break;
      case 'room.chat': emit('chat', d); break;
      case 'room.props': {
        var was = Boolean(room.info && room.info.started);
        if (room.info) room.info = Object.assign({}, room.info, d.room);
        emit('props', d.room);
        // Oyun başladı (site penceresindeki Başlat ya da oyunun kendisi): 'start' bir kez.
        if (d.room && d.room.started && !was) emit('start', d.room);
        break;
      }
      case 'room.closed': case 'room.kicked': case 'room.replaced':
        room.joined = false; room.info = null; room.players = []; room.state = {}; room.hostId = null;
        emit(ev === 'room.closed' ? 'room-closed' : ev === 'room.kicked' ? 'kicked' : 'room-closed', d); break;
      case 'net': {
        if (d && d.rejoined && d.room) {
          var prevH = room.hostId;
          setRoom(d.room);
          if (prevH && d.room.hostId && prevH !== d.room.hostId) emit('host', d.room.hostId);
        }
        emit('net', d);
        break;
      }
      case 'visibility': emit('visibility', d); emit(d.hidden ? 'pause' : 'resume', d); break;
      default: emit(ev, d);
    }
  }

  // ------------------------------------------------------------ dil
  function applyLang(d) {
    state.i18n.lang = d.lang; state.i18n.chain = d.chain || [d.lang]; state.i18n.supported = d.supported || state.i18n.supported;
    state.i18n.def = d.def || state.i18n.def; state.i18n.names = d.names || state.i18n.names;
    Object.keys(d.messages || {}).forEach(function (l) { state.i18n.messages[l] = d.messages[l]; });
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = d.lang; document.documentElement.dir = dirOf(d.lang);
      if (i18n.autoApply) i18n.apply();
    }
  }
  var warned = {};
  var i18n = {
    autoApply: true,
    get lang() { return state.i18n.lang; },
    get dir() { return dirOf(state.i18n.lang); },
    get languages() { return state.i18n.supported.slice(); },
    get chain() { return state.i18n.chain.slice(); },
    /** Dilin kendi adı: "de" -> "Deutsch" */
    name: function (tag) { if (state.i18n.names[tag]) return state.i18n.names[tag]; try { return new Intl.DisplayNames([tag], { type: 'language' }).of(tag); } catch (e) { return tag; } },
    has: function (key) { return state.i18n.chain.some(function (l) { var m = state.i18n.messages[l]; return m && key in m; }); },
    t: function (key, vars) {
      var chain = state.i18n.chain;
      for (var i = 0; i < chain.length; i++) {
        var m = state.i18n.messages[chain[i]];
        if (m && typeof m[key] === 'string') return formatMessage(m[key], vars, chain[i]);
      }
      if (!warned[key]) { warned[key] = 1; if (state.env === 'standalone') console.warn('[CaYaGame] çeviri yok:', key); }
      return key;
    },
    number: function (n, opts) { return fmtNumber(n, state.i18n.lang, opts); },
    date: function (d, opts) { return fmtDate(d, state.i18n.lang, opts); },
    format: function (msg, vars) { return formatMessage(msg, vars, state.i18n.lang); },
    /** Dili değiştir. Site seçimi hatırlar; "lang" olayı tetiklenir. */
    set: function (lang) { return call('lang.set', { lang: lang }).then(function (d) { applyLang(d); emit('lang', state.i18n.lang); return state.i18n.lang; }); },
    /** data-i18n="anahtar", data-i18n-attr="placeholder:anahtar;title:anahtar2", data-i18n-vars='{"n":3}' */
    apply: function (rootEl) {
      if (typeof document === 'undefined') return;
      var root = rootEl || document;
      Array.prototype.forEach.call(root.querySelectorAll('[data-i18n]'), function (el) {
        var vars = null; try { vars = el.getAttribute('data-i18n-vars') ? JSON.parse(el.getAttribute('data-i18n-vars')) : null; } catch (e) { /* */ }
        el.textContent = i18n.t(el.getAttribute('data-i18n'), vars);
      });
      Array.prototype.forEach.call(root.querySelectorAll('[data-i18n-attr]'), function (el) {
        el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
          var p = pair.split(':'); if (p.length === 2) el.setAttribute(p[0].trim(), i18n.t(p[1].trim()));
        });
      });
    },
    onChange: function (fn) { return on('lang', fn); },
  };

  // ------------------------------------------------------------ yerel kayıt
  var storageKey = function () { return 'cg:dev:' + (state.game ? state.game.slug : 'game'); };
  var storage = {
    get: function (key, fallback) { return Object.prototype.hasOwnProperty.call(state.storage, key) ? state.storage[key] : fallback; },
    keys: function () { return Object.keys(state.storage); },
    set: function (key, value) { state.storage[String(key)] = value; return call('storage.set', { key: String(key), value: value }); },
    remove: function (key) { delete state.storage[key]; return call('storage.remove', { key: String(key) }); },
    clear: function () { state.storage = {}; return call('storage.clear', {}); },
  };

  // Ayrı kökende (game.cayadev.com'da) tarayıcının localStorage'ı kapalıdır. Oyun localStorage kullanıyorsa
  // aynı arayüzle sitenin sakladığı bir yerine geçer. init() bitmeden okunanlar boş gelir.
  // SDK'nın kendi yerel kayıtları (tek başına kipte) yalnız tarayıcının gerçek deposuna yazılır, hiçbir zaman
  // aşağıdaki yedeğe değil: yedek storage.set'i çağırır, o da yerel kaydı tetikler; aynı yere yazmak sonsuz döngü olurdu.
  var realLS = null; var realSS = null;
  function probe(name) {
    try { var st = window[name]; st.setItem('__cg', '1'); st.removeItem('__cg'); return st; } catch (e) { return null; }
  }
  function installLocalStoragePolyfill() {
    realLS = probe('localStorage'); realSS = probe('sessionStorage');
    if (realLS) return false;
    var shim = {
      getItem: function (k) { var v = storage.get('ls:' + k); return v === undefined ? null : String(v); },
      setItem: function (k, v) { storage.set('ls:' + k, String(v)); },
      removeItem: function (k) { storage.remove('ls:' + k); },
      clear: function () { storage.keys().filter(function (k) { return k.indexOf('ls:') === 0; }).forEach(function (k) { storage.remove(k); }); },
      key: function (i) { var ks = storage.keys().filter(function (k) { return k.indexOf('ls:') === 0; }); return ks[i] ? ks[i].slice(3) : null; },
      get length() { return storage.keys().filter(function (k) { return k.indexOf('ls:') === 0; }).length; },
    };
    try { Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return shim; } }); return true; } catch (e) { return false; }
  }

  // ------------------------------------------------------------ özellikler
  var player = {
    get id() { return state.player && state.player.id; },
    get name() { return state.player && state.player.name; },
    get avatar() { return state.player && state.player.avatar; },
    get guest() { return !state.player || state.player.guest; },
    get signedIn() { return Boolean(state.player && state.player.signedIn); },
    get info() { return state.player ? Object.assign({}, state.player) : null; },
    /** Misafirin adı (oyundaki isim alanı). Girişliyse hesap adı kalır. */
    setName: function (name) { return call('player.setName', { name: String(name || '') }).then(function (p) { state.player = p; emit('player', p); return p; }); },
    /** Profil fotoğrafı: hesap fotoğrafı, yoksa oyunun verdiği varsayılan. */
    avatarOr: function (fallback) { return (state.player && state.player.avatar) || fallback; },
  };

  var save = {
    load: function (slot) { return call('save.get', { slot: slot || 'default' }); },
    store: function (slot, data) { if (data === undefined) { data = slot; slot = 'default'; } return call('save.put', { slot: slot || 'default', data: data }); },
    list: function () { return call('save.list', {}); },
    remove: function (slot) { return call('save.remove', { slot: slot || 'default' }); },
  };
  var scores = {
    submit: function (board, score, opts) { return call('score.submit', { board: board, score: score, meta: opts && opts.meta }); },
    top: function (board, opts) { return call('score.top', { board: board, limit: opts && opts.limit, offset: opts && opts.offset }); },
  };
  var achievements = {
    unlock: function (id) { return call('ach.unlock', { id: id }); },
    list: function () { return call('ach.list', {}); },
  };
  var ui = {
    signIn: function () { return call('ui.signIn', {}); },
    fullscreen: function (onOff) { return call('ui.fullscreen', { on: onOff !== false }); },
    lobby: function () { return call('ui.lobby', {}); },
    toast: function (text) { return call('ui.toast', { text: String(text).slice(0, 140) }); },
  };

  var rooms = {
    get inRoom() { return room.joined; },
    get info() { return room.info ? Object.assign({}, room.info, { players: room.players.slice(), hostId: room.hostId }) : null; },
    get code() { return room.info && room.info.code; },
    get me() { return room.me || (state.player && state.player.id); },
    get isHost() { return room.joined && room.hostId === rooms.me; },
    get hostId() { return room.hostId; },
    get players() { return room.players.slice(); },
    get state() { return Object.assign({}, room.state); },
    list: function (opts) { return call('room.list', opts || {}); },
    create: function (opts) { return call('room.create', opts || {}).then(function (v) { setRoom(v); return rooms.info; }); },
    join: function (code, opts) { return call('room.join', Object.assign({ code: code }, opts || {})).then(function (v) { setRoom(v); return rooms.info; }); },
    quickJoin: function (opts) { return call('room.quick', opts || {}).then(function (v) { setRoom(v); return rooms.info; }); },
    leave: function () { return call('room.leave', {}).then(function () { room.joined = false; room.info = null; room.players = []; room.state = {}; room.hostId = null; }); },
    /** Mesaj: to = 'others' (varsayılan) | 'all' | 'host' | oyuncu kimliği | kimlik dizisi */
    send: function (data, opts) { return call('room.send', { data: data, to: opts && opts.to }); },
    /** Paylaşılan durum. Host her anahtarı; oyuncu yalnız "players.<kendi kimliği>.*" anahtarlarını yazar. */
    setState: function (key, value) { return call('room.state', { key: key, value: value }); },
    setMyState: function (key, value) { return rooms.setState('players.' + rooms.me + '.' + key, value); },
    setProps: function (p) { return call('room.props', p || {}); },
    ready: function (r) { return call('room.ready', { ready: r !== false }); },
    kick: function (playerId) { return call('room.kick', { playerId: playerId }); },
    makeHost: function (playerId) { return call('room.host', { playerId: playerId }); },
    chat: function (text) { return call('room.chat', { text: text }); },
    /** Oyuncuyu bildir (sitenin bildirim sistemi). note verilmezse site oyuncuya nedenini sorar. */
    report: function (playerId, note) { return call('room.report', { playerId: playerId, note: note }); },
    openLobby: function () { return ui.lobby(); },
  };

  // ------------------------------------------------------------ başlatma
  var initPromise = null; var options = {};
  function init(opts) {
    if (opts) options = Object.assign(options, opts);
    if (initPromise) return initPromise;
    installLocalStoragePolyfill();
    initPromise = new Promise(function (resolve) {
      var done = false;
      var finish = function (d, env) {
        if (done) return; done = true;
        state.env = env; inHub = env === 'hub';
        state.player = d.player; state.game = d.game; state.features = d.features || {}; state.multiplayer = d.multiplayer || { mode: 'none' };
        state.storage = d.storage || {};
        applyLang(d.i18n);
        state.ready = true;
        if (d.room) setRoom(d.room);
        resolve(api.context);
        emit('ready', api.context);
        if (d.room) emit('room', rooms.info);
      };
      if (parentWin) {
        inHub = true;
        var id = ++seq;
        pending[id] = { resolve: function (d) { finish(d, 'hub'); }, reject: function () { inHub = false; standaloneInit().then(function (d) { finish(d, 'standalone'); }); } };
        try { parentWin.postMessage({ cg: 1, id: id, m: 'init', a: { sdk: VERSION } }, '*'); } catch (e) { /* */ }
        setTimeout(function () { if (!done && pending[id]) { delete pending[id]; inHub = false; standaloneInit().then(function (d) { finish(d, 'standalone'); }); } }, 2500);
      } else {
        standaloneInit().then(function (d) { finish(d, 'standalone'); });
      }
    });
    return initPromise;
  }

  /** Oyun yüklendi: site yükleme ekranını kaldırır. */
  function ready() { return init().then(function () { return call('ready', {}); }); }

  // ------------------------------------------------------------ tek başına kip (geliştirme)
  var dev = { channel: null, peers: {}, timer: null, joinedAt: 0 };
  // Tarayıcının deposu kapalıysa (ör. sandbox'lı çerçeve) veri yalnız bu sayfanın belleğinde kalır.
  function localGet() { if (!realLS) return {}; try { return JSON.parse(realLS.getItem(storageKey()) || '{}'); } catch (e) { return {}; } }
  function localPut() { if (!realLS) return; try { realLS.setItem(storageKey(), JSON.stringify(state.storage)); } catch (e) { /* */ } }

  var devMem = {};
  function standaloneInit() {
    var conf = options.languages || null;
    var loadManifest = options.manifest === false ? Promise.resolve(null)
      : fetch(options.manifest || 'cayagame.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return loadManifest.then(function (m) {
      var langs = conf || (m && m.languages) || { default: 'en', supported: ['en'] };
      var supported = (langs.supported || [langs.default]).map(canonical).filter(Boolean);
      var def = canonical(langs.default) || supported[0];
      var wanted = [];
      try { var q = new URLSearchParams(location.search).get('lang'); if (q) wanted.push(q); } catch (e) { /* */ }
      wanted = wanted.concat(navigator.languages || [navigator.language]);
      var lang = pickLang(supported, def, wanted);
      var chain = chainFor(lang, supported, def);
      var files = langs.files;
      var messages = {};
      var loads = files ? chain.map(function (l) {
        return fetch(files.replace('{lang}', l)).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { messages[l] = flatten(j); }).catch(function () { messages[l] = {}; });
      }) : [];
      state.game = { slug: (m && m.id) || 'game', version: (m && m.version) || '0.0.0' };
      var guestName = null; try { guestName = realLS ? realLS.getItem('cg:dev:name') : devMem.name || null; } catch (e) { /* */ }
      var pid = null; try { pid = realSS ? realSS.getItem('cg:dev:pid') : null; if (!pid) { pid = 'dev' + Math.random().toString(36).slice(2, 10); if (realSS) realSS.setItem('cg:dev:pid', pid); } } catch (e) { pid = 'dev' + Math.random().toString(36).slice(2, 10); }
      return Promise.all(loads).then(function () {
        return {
          player: { id: pid, name: guestName, avatar: null, guest: true, signedIn: false, nameSource: guestName ? 'typed' : 'none', avatarSource: 'game' },
          game: state.game, features: { leaderboards: (m && m.leaderboards) || [], achievements: (m && m.achievements) || [], cloudSave: Boolean(m && m.cloudSave) },
          multiplayer: (m && m.multiplayer) || { mode: 'none' }, storage: localGet(),
          i18n: { lang: lang, chain: chain, supported: supported, def: def, messages: messages },
        };
      });
    });
  }

  function devSend(msg) { if (dev.channel) dev.channel.postMessage(Object.assign({ from: rooms.me }, msg)); }
  function devPlayers() {
    var list = [{ id: rooms.me, name: state.player.name || 'Ben', guest: true, connected: true, joinedAt: dev.joinedAt, ready: false }];
    Object.keys(dev.peers).forEach(function (k) { list.push(dev.peers[k].p); });
    return list.sort(function (a, b) { return a.joinedAt - b.joinedAt; });
  }
  function devHost() { var p = devPlayers(); return p.length ? p[0].id : null; }
  function devJoin(code) {
    if (typeof BroadcastChannel === 'undefined') return Promise.reject(Object.assign(new Error('NO_BROADCAST'), { code: 'NO_BROADCAST' }));
    if (dev.channel) dev.channel.close();
    dev.peers = {}; dev.joinedAt = Date.now();
    dev.channel = new BroadcastChannel('cayagame-dev:' + state.game.slug + ':' + code);
    var me = function () { return { id: rooms.me, name: state.player.name || 'Ben', guest: true, connected: true, joinedAt: dev.joinedAt, ready: false }; };
    dev.channel.onmessage = function (e) {
      var d = e.data; if (!d || d.from === rooms.me) return;
      if (d.t === 'hello' || d.t === 'beat') {
        var isNew = !dev.peers[d.from];
        dev.peers[d.from] = { p: d.p, at: Date.now() };
        if (isNew) { handleEvent('room.player', { event: 'join', player: d.p }); handleEvent('room.host', { hostId: devHost() }); if (d.t === 'hello') { devSend({ t: 'beat', p: me() }); if (rooms.isHost) devSend({ t: 'state-all', state: room.state }); } }
      } else if (d.t === 'bye') { if (dev.peers[d.from]) { delete dev.peers[d.from]; handleEvent('room.player', { event: 'leave', player: { id: d.from } }); handleEvent('room.host', { hostId: devHost() }); } }
      else if (d.t === 'msg') { if (!d.to || d.to === 'others' || d.to === 'all' || d.to === rooms.me || (d.to === 'host' && rooms.isHost)) handleEvent('room.msg', { from: d.from, data: d.data }); }
      else if (d.t === 'state') handleEvent('room.state', { key: d.key, value: d.value, by: d.from });
      else if (d.t === 'state-all') Object.keys(d.state || {}).forEach(function (k) { room.state[k] = d.state[k]; });
      else if (d.t === 'chat') handleEvent('room.chat', { from: d.from, name: d.name, text: d.text, at: Date.now() });
    };
    clearInterval(dev.timer);
    dev.timer = setInterval(function () {
      devSend({ t: 'beat', p: me() });
      var t = Date.now();
      Object.keys(dev.peers).forEach(function (k) { if (t - dev.peers[k].at > 6000) { delete dev.peers[k]; handleEvent('room.player', { event: 'leave', player: { id: k } }); handleEvent('room.host', { hostId: devHost() }); } });
    }, 2000);
    devSend({ t: 'hello', p: me() });
    if (typeof window.addEventListener === 'function') window.addEventListener('pagehide', function () { devSend({ t: 'bye' }); });
    var v = { id: 'local', code: code, name: 'Yerel deneme', mode: null, visibility: 'private', maxPlayers: 8, started: false, locked: false, you: rooms.me, hostId: rooms.me, players: devPlayers(), state: {} };
    return new Promise(function (r) { setTimeout(function () { v.hostId = devHost(); v.players = devPlayers(); r(v); }, 300); });
  }

  function devJoined(v) { handleEvent('room.joined', v); return v; }

  function standalone(method, a) {
    switch (method) {
      case 'storage.set': case 'storage.remove': case 'storage.clear': localPut(); return Promise.resolve(true);
      case 'lang.set': {
        var lang = matchLang(canonical(a.lang) || 'en', state.i18n.supported) || state.i18n.def;
        var chain = chainFor(lang, state.i18n.supported, state.i18n.def);
        var files = (options.languages && options.languages.files) || null;
        var need = chain.filter(function (l) { return !state.i18n.messages[l]; });
        var p = files ? Promise.all(need.map(function (l) { return fetch(files.replace('{lang}', l)).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { state.i18n.messages[l] = flatten(j); }).catch(function () {}); })) : Promise.resolve();
        return p.then(function () { return { lang: lang, chain: chain, supported: state.i18n.supported, def: state.i18n.def, messages: {} }; });
      }
      case 'player.setName': {
        var n = String(a.name || '').trim().slice(0, 24);
        if (n.length < 2) return Promise.reject(Object.assign(new Error('BAD_NAME'), { code: 'BAD_NAME' }));
        try { if (realLS) realLS.setItem('cg:dev:name', n); else devMem.name = n; } catch (e) { /* */ }
        return Promise.resolve(Object.assign({}, state.player, { name: n, nameSource: 'typed' }));
      }
      case 'save.get': return Promise.resolve({ data: state.storage['save:' + a.slot] === undefined ? null : state.storage['save:' + a.slot], local: true });
      case 'save.put': state.storage['save:' + a.slot] = a.data; localPut(); return Promise.resolve({ ok: true, local: true });
      case 'save.list': return Promise.resolve({ slots: Object.keys(state.storage).filter(function (k) { return k.indexOf('save:') === 0; }).map(function (k) { return { slot: k.slice(5) }; }), local: true });
      case 'save.remove': delete state.storage['save:' + a.slot]; localPut(); return Promise.resolve({ ok: true });
      case 'score.submit': {
        var key = 'score:' + a.board; var prev = state.storage[key];
        var improved = prev === undefined || a.score > prev; if (improved) { state.storage[key] = a.score; localPut(); }
        return Promise.resolve({ improved: improved, best: improved ? a.score : prev, rank: null, local: true });
      }
      case 'score.top': return Promise.resolve({ top: [], me: null, local: true });
      case 'ach.unlock': { var k2 = 'ach:' + a.id; var isNew = !state.storage[k2]; state.storage[k2] = Date.now(); localPut(); if (isNew) console.info('[CaYaGame] başarım açıldı:', a.id); return Promise.resolve({ ok: true, new: isNew, local: true }); }
      case 'ach.list': return Promise.resolve({ unlocked: Object.keys(state.storage).filter(function (k) { return k.indexOf('ach:') === 0; }).map(function (k) { return { id: k.slice(4), at: state.storage[k] }; }) });
      case 'ui.fullscreen': try { if (a.on) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) { /* */ } return Promise.resolve(true);
      case 'ui.signIn': console.info('[CaYaGame] giriş yalnız game.cayadev.com üzerinde çalışır.'); return Promise.resolve(false);
      case 'ui.toast': console.info('[CaYaGame]', a.text); return Promise.resolve(true);
      // Sitede odaya girişi "room.joined" olayı bildirir; yerelde de aynısı olsun ki oyunun on('room') dinleyicisi çalışsın.
      case 'ui.lobby': case 'room.quick': case 'room.create': return devJoin('LOCAL').then(devJoined);
      case 'room.join': return devJoin(String(a.code || 'LOCAL').toUpperCase()).then(devJoined);
      case 'room.list': return Promise.resolve([]);
      case 'room.leave': devSend({ t: 'bye' }); if (dev.channel) dev.channel.close(); dev.channel = null; clearInterval(dev.timer); return Promise.resolve(true);
      case 'room.send': devSend({ t: 'msg', to: a.to, data: a.data }); if (a.to === 'all' || (a.to === 'host' && rooms.isHost) || a.to === rooms.me) setTimeout(function () { handleEvent('room.msg', { from: rooms.me, data: a.data }); }, 0); return Promise.resolve({ delivered: Object.keys(dev.peers).length });
      case 'room.state': {
        var own = String(a.key).indexOf('players.' + rooms.me + '.') === 0;
        if (!own && !rooms.isHost) return Promise.reject(Object.assign(new Error('NOT_HOST'), { code: 'NOT_HOST' }));
        handleEvent('room.state', { key: a.key, value: a.value === undefined ? null : a.value, by: rooms.me }); devSend({ t: 'state', key: a.key, value: a.value === undefined ? null : a.value }); return Promise.resolve({ ok: true });
      }
      case 'room.chat': devSend({ t: 'chat', name: state.player.name || 'Ben', text: a.text }); handleEvent('room.chat', { from: rooms.me, name: state.player.name || 'Ben', text: a.text, at: Date.now() }); return Promise.resolve({ ok: true });
      case 'room.props': {
        // Yerel denemede de 'props' ve ilk başlatmada 'start' olayı gelsin.
        if (room.info && a && 'started' in a) { var nr = Object.assign({}, room.info, { started: Boolean(a.started) }); setTimeout(function () { handleEvent('room.props', { room: nr }); }, 0); }
        return Promise.resolve({ ok: true });
      }
      case 'room.ready': case 'room.kick': case 'room.host': return Promise.resolve({ ok: true });
      case 'room.report': return Promise.resolve({ ok: true, local: true });
      case 'ready': return Promise.resolve(true);
      default: return Promise.reject(Object.assign(new Error('UNKNOWN'), { code: 'UNKNOWN' }));
    }
  }

  var api = {
    version: VERSION,
    init: init,
    ready: ready,
    on: on, off: off,
    get env() { return state.env; },
    get isReady() { return state.ready; },
    get context() { return { env: state.env, player: player.info, lang: state.i18n.lang, game: state.game, multiplayer: state.multiplayer, features: state.features }; },
    get game() { return state.game; },
    get multiplayer() { return state.multiplayer; },
    player: player, i18n: i18n, t: function (k, v) { return i18n.t(k, v); },
    storage: storage, save: save, scores: scores, achievements: achievements, rooms: rooms, ui: ui,
    _internal: { formatMessage: formatMessage, flatten: flatten, pickLang: pickLang, chainFor: chainFor, canonical: canonical, handleEvent: handleEvent, state: state },
  };

  // Sayfa yüklenince el sıkışma kendiliğinden başlar; oyun yine de `await CaYaGame.init()` demeli.
  if (typeof document !== 'undefined' && window.parent !== undefined) setTimeout(function () { init(); }, 0);

  return api;
});
