/*
 * Yılan Arenası: ekranlar, oyun döngüsü, kipler, profil, skor ve başarımlar.
 * Kipler: klasik (15 seviye), sonsuz, günlük meydan okuma, arena (botlar, aynı cihazda iki kişi), çevrim içi oda.
 */
import { loadSdk } from './sdk.js';
import { Sim, makeConfig, TICK_RATE, POWERS, POWER_TICKS } from './engine/sim.js';
import { LEVELS, dateKey, dailyRules, ARENA_STYLES, buildMap } from './engine/maps.js';
import { BOT_LEVELS } from './engine/ai.js';
import { Renderer, drawShowcase, drawMapThumb, drawPowerIcon, POWER_COLORS } from './render.js';
import { Sfx } from './audio.js';
import { Controls } from './input.js';
import { OnlineArena, cleanSettings, seated } from './net.js';
import { SKINS, skinById, TEAM_COLORS } from './skins.js';
import { ACHIEVEMENTS, LEADERBOARDS, mergeProfile, record, skinUnlocked, skinFor } from './profile.js';

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c !== null && c !== undefined) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
};
const mq = (q) => { try { return window.matchMedia ? window.matchMedia(q) : null; } catch (_) { return null; } };

const SCREENS = ['menu', 'levels', 'arena', 'room', 'play', 'skins', 'ach', 'board', 'help', 'settings'];
const STEP_MS = 1000 / TICK_RATE;

let G = null; let t = (k) => k; let P = null;
let renderer = null; let scene = null; let demo = null; const sfx = new Sfx(); let controls = null;
let screen = 'menu'; const history = [];
let session = null;    // yerel oyun ya da { kind: 'online' }
let net = null;        // OnlineArena
let reduced = false;

// ================================================================ açılış
async function boot() {
  G = await loadSdk();
  await G.init({ languages: { default: 'tr', supported: ['tr', 'en'], files: 'locales/{lang}.json' }, manifest: '../cayagame.json' });
  t = (k, v) => G.t(k, v);
  const rm = mq('(prefers-reduced-motion: reduce)');
  reduced = Boolean(rm && rm.matches);
  if (rm && rm.addEventListener) rm.addEventListener('change', (e) => { reduced = e.matches; applySettings(); });
  await loadProfile();

  renderer = new Renderer($('stage'), { reduced, fx: P.settings.fx });
  scene = new Renderer($('scene'), { reduced, fx: P.settings.fx });
  controls = new Controls({ onDir: playerDir, onBoost: playerBoost, onPause: togglePause, onAny: () => sfx.unlock() });
  controls.attachSwipe($('stage'));
  controls.attachPad($('touch'));
  document.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });

  wireUi();
  applySettings();
  G.i18n.apply();
  renderAll();
  G.on('lang', () => { G.i18n.apply(); renderAll(); });
  G.on('player', () => renderMe());
  G.on('pause', () => { controls.reset(); if (session && session.kind === 'local' && !session.paused && !session.ended) togglePause(); });
  G.on('resume', () => { if (net && G.rooms.inRoom) net.requestSync(); });
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('blur', () => controls.reset());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { controls.reset(); return; }
    if (net && G.rooms.inRoom) net.requestSync();
  });
  G.on('room', () => onRoom());
  G.on('room-closed', () => { if (net) { toast(t('room.closed'), 'bad'); leaveOnline(false); } });
  G.on('kicked', () => { if (net) { toast(t('room.kicked'), 'bad'); leaveOnline(false); } });

  $('boot').hidden = true; $('app').hidden = false;
  show('menu', false);
  requestAnimationFrame(frame);
  G.ready();
  if (G.rooms.inRoom) onRoom();
}

// ================================================================ profil
async function loadProfile() {
  let raw = null;
  try { const r = await G.save.load('profile'); raw = r && r.data; } catch (_) { raw = null; }
  if (!raw) { try { raw = G.storage.get('profile', null); } catch (_) { raw = null; } }
  P = mergeProfile(raw);
}
let saveTimer = 0;
function saveProfile() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    Promise.resolve().then(() => G.storage.set('profile', P)).catch(() => {});
    Promise.resolve().then(() => G.save.store('profile', P)).catch(() => {});
  }, 300);
}

/** Oyun sonucunu işler: başarımlar, skor tabloları, açılan kostümler. */
function commit(result) {
  const { unlocked, records } = record(P, result);
  saveProfile();
  for (const id of unlocked) {
    G.achievements.unlock(id).catch(() => {});
    const skin = skinFor(id);
    toast(`${t('ach.' + id + '.name')}` + (skin ? ` · ${t('skins.unlocked', { name: t('skin.' + skin) })}` : ''), 'good');
  }
  if (unlocked.length) sfx.play('ach');
  const submit = (board, v) => { if (v > 0) G.scores.submit(board, Math.round(v)).catch(() => {}); };
  if (result.mode === 'classic') submit('classic-score', result.score);
  if (result.mode === 'endless') submit('endless-score', result.score);
  if (result.mode === 'arena') submit('arena-score', result.score);
  if (result.mode === 'daily') submit('daily-streak', P.daily.streak);
  submit('longest', result.maxLen || 0);
  return { unlocked, records };
}

// ================================================================ ekranlar
function show(name, push = true) {
  if (push && screen !== name) history.push(screen);
  screen = name;
  for (const s of SCREENS) { const e = $('screen-' + s); if (e) e.hidden = s !== name; }
  controls.active = name === 'play';
  layoutScene();
  if (name === 'play') { renderer.resize(); updateTouch(); }
  if (name === 'menu') renderMenu();
  if (name === 'levels') renderLevels();
  if (name === 'arena') renderArenaSetup();
  if (name === 'skins') renderSkins();
  if (name === 'ach') renderAch();
  if (name === 'board') renderBoard();
  if (name === 'help') renderHelp();
  if (name === 'settings') renderSettings();
  if (name === 'room') renderRoom();
  const main = $('screen-' + name); if (main && main.scrollTo) main.scrollTo(0, 0);
}
function back() {
  if (screen === 'room') return leaveOnline(true);
  const prev = history.pop() || 'menu';
  show(prev === 'play' ? 'menu' : prev, false);
}

function wireUi() {
  document.querySelectorAll('.sound-btn').forEach((b) => b.addEventListener('click', () => { P.settings.sound = !P.settings.sound; applySettings(); saveProfile(); sfx.play('ui'); }));
  $('btn-settings').addEventListener('click', () => { sfx.play('ui'); show('settings'); });
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', back));
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { sfx.play('ui'); show(b.dataset.go); }));
  $('btn-skin-chip').addEventListener('click', () => show('skins'));
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    sfx.unlock(); sfx.play('ui');
    const m = b.dataset.mode;
    if (m === 'classic') show('levels');
    else if (m === 'arena') show('arena');
    else if (m === 'online') openOnline();
    else if (m === 'daily') startDaily();
    else if (m === 'endless') startEndless();
  }));
  const lang = $('lang');
  lang.addEventListener('change', () => G.i18n.set(lang.value));
  $('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await G.player.setName($('name-input').value); toast(t('player.saved'), 'good'); renderMe(); } catch (_) { toast(t('player.badName'), 'bad'); }
  });
  $('sign-in').addEventListener('click', (e) => { e.preventDefault(); G.ui.signIn(); });
  $('btn-pause').addEventListener('click', togglePause);
  $('pause-resume').addEventListener('click', togglePause);
  $('pause-restart').addEventListener('click', () => { $('pause').hidden = true; restartLocal(); });
  $('pause-quit').addEventListener('click', () => { $('pause').hidden = true; if (session && session.kind === 'online') leaveOnline(true); else quitLocal(); });
  $('room-leave').addEventListener('click', () => leaveOnline(true));
  $('room-start').addEventListener('click', () => { if (net && net.begin()) sfx.play('count', { go: true }); });
  window.addEventListener('resize', () => { if (screen === 'play') { renderer.resize(); layoutStage(); } layoutScene(); });
}

function applySettings() {
  sfx.enabled = P.settings.sound;
  document.querySelectorAll('.sound-btn').forEach((b) => { b.setAttribute('aria-pressed', String(P.settings.sound)); b.classList.toggle('muted', !P.settings.sound); });
  for (const r of [renderer, scene]) if (r) { r.reduced = reduced; r.fx = P.settings.fx; r.grid = P.settings.grid; r.layerKey = ''; }
  document.documentElement.classList.toggle('reduced', reduced);
  updateTouch();
}

function updateTouch() {
  const coarse = mq('(pointer: coarse)');
  const on = P.settings.dpad === 'on' || (P.settings.dpad === 'auto' && coarse && coarse.matches);
  $('touch').hidden = !on || screen !== 'play';
  const arena = session && (session.kind === 'online' || session.mode === 'arena');
  $('boost-btn').hidden = !arena;
  layoutStage();
}
/** Göstergeler haritanın üstüne binmesin: üstte şerit, geniş ekranda sağda sıralama, dik telefonda altta tuşlar için yer. */
function layoutStage() {
  const w = window.innerWidth || 1280; const h = window.innerHeight || 720;
  const arena = session && (session.kind === 'online' || session.mode === 'arena');
  const narrow = w <= 700 || (w <= 1000 && h > w); const pad = !$('touch').hidden;
  renderer.inset = { top: narrow ? 138 : 74, right: arena && !narrow ? 188 : 0, bottom: pad && h > w ? 190 : 0, left: pad && w > h ? 170 : 0 };
  // Küçük harita koşma düğmesine binmez: dik ekranda üstüne, yatayda soluna geçer
  renderer.mapShift = !(pad && arena) ? [0, 0] : h > w ? [0, 108] : [112, 0];
}

function renderAll() {
  const lang = $('lang'); lang.textContent = '';
  for (const l of G.i18n.languages) lang.appendChild(el('option', { value: l, text: G.i18n.name(l) }));
  lang.value = G.i18n.lang;
  document.title = `${t('title')} · CaYaGame`;
  if (screen !== 'play') show(screen, false);
}

function toast(text, kind = '') {
  const box = $('toasts');
  const n = el('div', { class: 'toast ' + kind, text });
  box.appendChild(n);
  setTimeout(() => n.classList.add('out'), 2600);
  setTimeout(() => n.remove(), 3100);
}

// ------------------------------------------------------------ menü
function renderMe() {
  const p = G.player;
  $('me-name').textContent = p.name || t('player.guest');
  $('me-avatar').src = p.avatarOr ? p.avatarOr('assets/avatar.png') : 'assets/avatar.png';
  $('me-stats').textContent = t('player.stats', { games: P.stats.games, longest: P.stats.longest, kills: P.stats.kills });
  const guest = !p.signedIn;
  $('name-form').hidden = !guest;
  if (guest && document.activeElement !== $('name-input')) $('name-input').value = p.name || '';
  $('sign-in').hidden = !guest || G.env !== 'hub';
}

function renderMenu() {
  renderMe();
  const day = dateKey(); const rules = dailyRules(day);
  $('daily-desc').textContent = t('daily.twist.' + rules.twist);
  const today = P.daily.scores[day];
  if (today) $('daily-desc').textContent = t('meta.dailyToday', { score: today, streak: P.daily.streak });
  $('meta-classic').textContent = t('meta.classic', { level: P.classic.unlocked, total: LEVELS.length });
  $('meta-endless').textContent = P.best.endless ? t('meta.best', { score: P.best.endless }) : '';
}

/** Canlı sahne: menülerde botların oynadığı bir arena. Menüde kendi kostümünü taşıyan yılan izlenir, kurulumda seçilen harita görünür. */
function layoutScene() {
  if (!scene || screen === 'play') return;
  const w = window.innerWidth || 1280; const h = window.innerHeight || 720;
  scene.resize(); scene.cam.ready = false;
  const side = screen === 'menu' || screen === 'arena';
  $('scene').classList.toggle('dim', !side);
  scene.scene = screen === 'arena' ? 'cover' : 'follow';
  scene.inset = { top: 0, right: 0, bottom: 0, left: 0 };
  if (side && (w <= 700 || (w <= 1000 && h > w))) scene.inset.bottom = Math.max(0, h * 0.73 - w * 0.25);
  else if (side) { const r = $('screen-' + screen).querySelector('.side-wrap').getBoundingClientRect(); scene.inset.left = Math.min(w * 0.7, Math.max(0, r.right + (screen === 'arena' ? 100 : 96) - h * 0.12)); }
}
function newDemo(style) {
  const sim = new Sim(makeConfig('arena', { mapKey: `a:${style}:1`, minutes: 5 }));
  ['mint', 'ember', 'sky', 'violet', 'sun', 'rose', 'lime'].forEach((skin, n) => sim.addSnake({ id: 'd' + n, name: '', skin: n ? skin : P.skin, bot: n % 2 ? 'normal' : 'hard' }));
  for (let k = 0; k < 240; k++) sim.step();
  sim.drainEvents();
  scene.reset();
  return { sim, style, acc: 0, last: 0 };
}
function drawScene(now) {
  const style = screen === 'arena' ? P.settings.style : screen === 'room' && net ? net.settings.style : demo ? demo.style : 'pillars';
  if (!demo || demo.style !== style || demo.sim.phase !== 'play') demo = newDemo(style);
  const s = demo.sim; const mine = s.snake('d0'); if (mine) mine.skin = P.skin;
  if (!reduced) {
    demo.acc += demo.last ? Math.min(150, now - demo.last) : 0;
    for (let n = 0; demo.acc >= STEP_MS && n < 4; n++) { demo.acc -= STEP_MS; s.step(); scene.onEvents(s, s.drainEvents(), []); }
  }
  demo.last = now;
  scene.draw(s, reduced ? 0 : Math.min(1, demo.acc / STEP_MS), now, { follow: 'd0' });
  if (screen !== 'menu') return;
  const c = $('me-skin'); const sc = c.getContext && c.getContext('2d');
  if (sc) drawShowcase(sc, c.width, c.height, now, P.skin, { reduced, cell: 20, len: 9, wave: 0.8 });
}

// ------------------------------------------------------------ seviyeler
function renderLevels() {
  const box = $('levels'); box.textContent = '';
  LEVELS.forEach((L) => {
    const locked = L.id > P.classic.unlocked;
    const stars = P.classic.stars[L.id] || 0;
    const cv = el('canvas', { width: 256, height: 160, 'aria-hidden': 'true' });
    const cx = cv.getContext && cv.getContext('2d'); if (cx) drawMapThumb(cx, 256, 160, buildMap('c:' + L.id));
    const b = el('button', { type: 'button', class: 'level' + (locked ? ' locked' : '') + (stars ? ' done' : ''), disabled: locked, 'aria-label': t('levels.aria', { n: L.id }) },
      cv,
      el('b', { text: String(L.id) }),
      el('span', { class: 'stars', text: '★'.repeat(stars) + '☆'.repeat(3 - stars), 'aria-hidden': 'true' }),
      el('small', { text: locked ? t('levels.locked') : P.classic.best[L.id] ? t('meta.best', { score: P.classic.best[L.id] }) : t('levels.goal', { n: L.goal }) }));
    b.addEventListener('click', () => startClassic(L.id));
    box.appendChild(b);
  });
}

// ------------------------------------------------------------ kurulum formu yardımcıları
function seg(label, name, options, value, onChange, disabled = false) {
  const wrap = el('div', { class: 'field' + (options.length > 4 ? ' full' : '') }, el('span', { class: 'field-label', text: label }));
  const row = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  for (const [v, text] of options) {
    const b = el('button', { type: 'button', class: 'seg-btn' + (String(v) === String(value) ? ' on' : ''), role: 'radio', 'aria-checked': String(String(v) === String(value)), disabled, text });
    b.addEventListener('click', () => { if (disabled) return; sfx.play('ui'); onChange(v); });
    row.appendChild(b);
  }
  wrap.appendChild(row);
  return wrap;
}
function styleOptions() { return ARENA_STYLES.map((s) => [s, t('style.' + s)]); }

function renderArenaSetup() {
  const f = $('arena-form'); f.textContent = '';
  const S = P.settings;
  const up = (k) => (v) => { S[k] = v; saveProfile(); renderArenaSetup(); };
  f.appendChild(seg(t('setup.type'), 'teams', [[false, t('setup.ffa')], [true, t('setup.teams')]], S.teams, up('teams')));
  f.appendChild(seg(t('setup.bots'), 'bots', [1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), S.bots, up('bots')));
  f.appendChild(seg(t('setup.botLevel'), 'botLevel', BOT_LEVELS.map((l) => [l, t('bot.' + l)]), S.botLevel, up('botLevel')));
  f.appendChild(seg(t('setup.map'), 'style', styleOptions(), S.style, up('style')));
  f.appendChild(seg(t('setup.minutes'), 'minutes', [2, 3, 5].map((n) => [n, t('setup.min', { n })]), S.minutes, up('minutes')));
  f.appendChild(seg(t('setup.players'), 'twoPlayer', [[false, t('setup.one')], [true, t('setup.two')]], S.twoPlayer, up('twoPlayer')));
  if (S.twoPlayer) {
    const unlocked = SKINS.filter((k) => skinUnlocked(P, k.id));
    f.appendChild(seg(t('setup.p2skin'), 'skin2', unlocked.map((k) => [k.id, t('skin.' + k.id)]), S.skin2, up('skin2')));
    f.appendChild(el('p', { class: 'muted', text: t('setup.twoHint') }));
  }
  const start = el('button', { type: 'button', class: 'btn primary big', text: t('setup.start') });
  start.addEventListener('click', () => startArena());
  f.appendChild(el('footer', { class: 'side-foot' }, start));
}

// ================================================================ yerel oyun
function newSession(mode, extra = {}) {
  closeOverlays();
  renderer.reset();
  session = { kind: 'local', mode, paused: false, ended: false, acc: 0, last: 0, countdown: 0, stats: { foods: 0, golds: 0, powers: new Set() }, ...extra };
  updateTouch();
}

function me() { return G.player.name || t('player.you'); }

function startClassic(level) {
  newSession('classic', { level, lives: 3, total: 0, levelDeaths: 0 });
  loadLevel();
  show('play');
}
function loadLevel() {
  const s = session;
  s.sim = new Sim(makeConfig('classic', { level: s.level, seed: Date.now() % 1e9 }));
  s.sim.addSnake({ id: 'p1', name: me(), skin: P.skin });
  s.ids = ['p1'];
  controls.twoPlayer = false;
  beginCountdown();
}
function startEndless() {
  newSession('endless');
  session.sim = new Sim(makeConfig('endless', {}));
  session.sim.addSnake({ id: 'p1', name: me(), skin: P.skin });
  session.ids = ['p1']; controls.twoPlayer = false;
  beginCountdown(); show('play');
}
function startDaily() {
  const date = dateKey();
  newSession('daily', { date });
  session.sim = new Sim(makeConfig('daily', { date }));
  session.sim.addSnake({ id: 'p1', name: me(), skin: P.skin });
  session.ids = ['p1']; controls.twoPlayer = false;
  beginCountdown(); show('play');
}
function startArena() {
  const S = P.settings;
  const players = [{ id: 'p1', name: me() }];
  if (S.twoPlayer) players.push({ id: 'p2', name: t('setup.p2name') });
  const bots = Math.min(S.bots, 9 - players.length);
  const size = players.length + bots <= 3 ? 0 : players.length + bots <= 6 ? 1 : 2;
  newSession('arena', { twoPlayer: S.twoPlayer });
  const sim = new Sim(makeConfig('arena', { mapKey: `a:${S.style}:${size}`, teams: S.teams, minutes: S.minutes }));
  const order = []; players.forEach((p) => order.push(p)); for (let b = 1; b <= bots; b++) order.push({ id: 'bot' + b, name: 'BOT-' + b, bot: S.botLevel });
  const botSkins = ['ember', 'violet', 'sky', 'sun', 'rose', 'lime', 'mint'];
  order.forEach((p, n) => {
    // takımda iki oyuncu aynı takımda: insanlar 0, botlar dengeli
    const team = S.teams ? (p.bot ? (n % 2 === 0 ? 0 : 1) : 0) : 0;
    const skin = p.id === 'p1' ? P.skin : p.id === 'p2' ? S.skin2 : botSkins[(n - players.length) % botSkins.length];
    sim.addSnake({ id: p.id, name: p.name, skin, team, bot: p.bot || null });
  });
  if (S.teams) {
    // takımları sayıca dengele: insanlar takım 0, botların fazlası takım 1
    const counts = [0, 0]; sim.snakes.forEach((s) => { if (!s.bot) counts[0]++; });
    sim.snakes.filter((s) => s.bot).forEach((s) => { s.team = counts[0] <= counts[1] ? 0 : 1; counts[s.team]++; });
  }
  session.sim = sim; session.ids = players.map((p) => p.id);
  controls.twoPlayer = S.twoPlayer;
  beginCountdown(); show('play');
}

function beginCountdown() {
  session.countdown = performance.now() + (reduced ? 1500 : 3000);
  session.lastCount = -1; session.acc = 0;
  $('countdown').hidden = false;
}

function restartLocal() {
  if (!session || session.kind !== 'local') return;
  const m = session.mode;
  if (m === 'classic') startClassic(session.level);
  else if (m === 'endless') startEndless();
  else if (m === 'daily') startDaily();
  else startArena();
}
function quitLocal() { session = null; controls.active = false; show('menu'); }

function togglePause() {
  if (!session || screen !== 'play') return;
  const pane = $('pause');
  if (session.kind === 'online') { pane.hidden = !pane.hidden; $('pause-restart').hidden = true; $('pause-quit').textContent = t('room.leave'); return; }
  if (session.ended) return;
  session.paused = !session.paused;
  pane.hidden = !session.paused;
  $('pause-restart').hidden = false; $('pause-quit').textContent = t('pause.quit');
  session.acc = 0; session.last = 0;
  if (session.paused) $('pause-resume').focus();
}

function closeOverlays() { $('pause').hidden = true; $('results').hidden = true; $('banner').hidden = true; $('countdown').hidden = true; }

// ------------------------------------------------------------ girdi
function playerDir(p, d) {
  if (!session) return;
  if (session.kind === 'online') { if (net) net.input(d); return; }
  if (session.paused || session.ended) return;
  const id = session.ids[p]; if (id) session.sim.input(id, d);
}
function playerBoost(p, on) {
  if (!session) return;
  if (session.kind === 'online') { if (net) net.input(undefined, on); return; }
  const id = session.ids[p]; if (id) session.sim.input(id, undefined, on);
}

// ================================================================ döngü
function frame(now) {
  requestAnimationFrame(frame);
  controls.pollPads();
  if (screen !== 'play') { drawScene(now); return; }
  if (!session) return;
  if (session.kind === 'online') { onlineFrame(now); return; }
  const s = session; const sim = s.sim;
  if (s.countdown) {
    const left = Math.ceil((s.countdown - now) / 1000);
    if (left !== s.lastCount) { s.lastCount = left; const cd = $('countdown'); cd.textContent = left > 0 ? String(left) : t('hud.go'); cd.classList.remove('pop'); void cd.offsetWidth; cd.classList.add('pop'); sfx.play('count', { go: left <= 0 }); }
    if (now >= s.countdown + 350) { s.countdown = 0; $('countdown').hidden = true; s.last = now; }
  } else if (!s.paused && !s.ended && sim.phase === 'play') {
    if (!s.last) s.last = now;
    s.acc += Math.min(250, now - s.last); s.last = now;
    let n = 0;
    while (s.acc >= STEP_MS && n < 6 && sim.phase === 'play') {
      s.acc -= STEP_MS; n++;
      sim.step();
      handleEvents(sim, sim.drainEvents(), s.ids);
    }
    if (sim.phase !== 'play') phaseEnd();
  }
  const alpha = s.countdown || s.paused || s.ended ? 0 : s.acc / STEP_MS;
  renderer.draw(sim, alpha, now, { myIds: s.ids, follow: s.ids[0] });
  hud(sim, s.ids[0]);
}

function handleEvents(sim, events, ids) {
  renderer.onEvents(sim, events, ids);
  const st = session && session.stats;
  for (const e of events) {
    const mine = ids.includes(e.id);
    if (e.e === 'eat' && mine) { sfx.play(e.k === 1 ? 'gold' : e.k === 2 ? 'drop' : 'eat'); if (st && e.id === ids[0]) { if (e.k === 1) st.golds++; if (e.k !== 2) st.foods++; } }
    else if (e.e === 'power' && mine) { sfx.play('power'); if (st && e.id === ids[0]) st.powers.add(e.k); powerBanner(e.k); }
    else if (e.e === 'die') sfx.play(mine ? 'die' : 'other-die');
    else if (e.e === 'kill' && mine) sfx.play('kill');
    else if (e.e === 'shield' && mine) sfx.play('shield');
    else if (e.e === 'exit') { sfx.play('exit'); banner(t('hud.exitOpen')); }
  }
  for (const id of ids) { const s = sim.snake(id); if (s && s.alive && sim.boosting(s)) sfx.play('boost'); }
}

function banner(text, ms = 1400) {
  const b = $('banner'); b.textContent = text; b.hidden = false; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  clearTimeout(banner.timer); banner.timer = setTimeout(() => { b.hidden = true; }, ms);
}
function powerBanner(k) { banner(t('power.' + k + '.name'), 1000); }

/** Yerel turun bitişi: kip kurallarına göre devam, can, sonuç. */
function phaseEnd() {
  const s = session; const sim = s.sim; const p1 = sim.snake('p1');
  if (s.mode === 'classic') {
    if (sim.phase === 'dead') {
      s.lives--; s.levelDeaths++; s.total += p1.score;
      if (s.lives > 0) {
        s.ended = true;
        banner(t('hud.lifeLost', { n: s.lives }), 1300);
        setTimeout(() => { if (session !== s) return; s.ended = false; renderer.reset(); loadLevel(); }, 1400);
        return;
      }
      s.ended = true; sfx.play('over');
      const runScore = s.total;
      const res = commit({ mode: 'classic', score: runScore, maxLen: p1.maxLen, foods: s.stats.foods, golds: s.stats.golds, powers: [...s.stats.powers], deaths: s.levelDeaths });
      showResults({ title: t('res.gameOver'), sub: t('res.reached', { n: s.level }), stats: [[t('hud.score'), runScore], [t('res.longest'), p1.maxLen]], res, actions: [[t('res.retry'), () => startClassic(s.level), true], [t('res.levels'), () => { quitLocal(); show('levels'); }], [t('res.menu'), quitLocal]] });
      return;
    }
    if (sim.phase === 'clear') {
      s.ended = true; sfx.play('clear');
      const bonus = 100 * s.level + s.lives * 50;
      const levelScore = p1.score + bonus;
      s.total += levelScore;
      const flawless = s.levelDeaths === 0;
      const res = commit({ mode: 'classic', score: s.total, levelScore, maxLen: p1.maxLen, foods: s.stats.foods, golds: s.stats.golds, powers: [...s.stats.powers], cleared: true, level: s.level, flawless, deaths: s.levelDeaths });
      const last = s.level >= LEVELS.length;
      const actions = last ? [[t('res.menu'), quitLocal, true]] : [[t('res.next'), () => { s.level++; s.levelDeaths = 0; s.ended = false; s.stats = { foods: 0, golds: 0, powers: new Set() }; closeOverlays(); renderer.reset(); loadLevel(); }, true], [t('res.menu'), quitLocal]];
      showResults({ title: last ? t('res.allClear') : t('res.levelClear', { n: s.level }), sub: flawless ? t('res.flawless') : '', stats: [[t('res.levelScore'), levelScore], [t('res.bonus'), bonus], [t('res.total'), s.total]], res, actions });
      return;
    }
  }
  s.ended = true;
  if (s.mode === 'endless' || s.mode === 'daily') {
    sfx.play('over');
    const res = commit({ mode: s.mode, score: p1.score, maxLen: p1.maxLen, foods: s.stats.foods, golds: s.stats.golds, powers: [...s.stats.powers], date: s.date });
    const sub = s.mode === 'daily' ? t('res.dailySub', { streak: P.daily.streak }) : '';
    showResults({ title: sim.phase === 'over' ? t('res.timeUp') : t('res.gameOver'), sub, stats: [[t('hud.score'), p1.score], [t('res.longest'), p1.maxLen], [t('res.best'), s.mode === 'daily' ? P.daily.scores[s.date] || p1.score : P.best.endless]], res, actions: [[t('res.retry'), restartLocal, true], [t('res.menu'), quitLocal]] });
    return;
  }
  // arena
  const r = sim.results();
  const mine = r.players.find((x) => x.id === 'p1');
  const teamWon = r.teams ? r.teams[0].team === mine.team && r.teams[0].score > r.teams[1].score : false;
  const res = commit({ mode: 'arena', score: mine.score, maxLen: mine.maxLen, foods: s.stats.foods, golds: s.stats.golds, powers: [...s.stats.powers], kills: mine.kills, deaths: mine.deaths, bestStreak: mine.bestStreak, place: mine.place, players: r.players.length, teams: Boolean(r.teams), teamWon, online: false, humans: 1 });
  sfx.play(mine.place === 1 || teamWon ? 'clear' : 'over');
  showResults({ title: r.teams ? (teamWon ? t('res.teamWin') : t('res.teamLose')) : mine.place === 1 ? t('res.win') : t('res.place', { n: mine.place }), sub: '', ranking: r, myIds: s.ids, res, actions: [[t('res.again'), restartLocal, true], [t('res.setup'), () => { quitLocal(); show('arena'); }], [t('res.menu'), quitLocal]] });
}

function showResults({ title, sub = '', stats = [], ranking = null, myIds = [], res = null, actions = [] }) {
  $('res-title').textContent = title;
  $('res-sub').textContent = sub;
  const st = $('res-stats'); st.textContent = '';
  for (const [k, v] of stats) st.appendChild(el('div', { class: 'res-stat' }, el('span', { text: k }), el('b', { text: G.i18n.number ? G.i18n.number(v) : String(v) })));
  const rk = $('res-rank'); rk.textContent = ''; rk.hidden = !ranking;
  if (ranking) {
    if (ranking.teams) rk.appendChild(el('li', { class: 'team-row' }, ...ranking.teams.map((tm) => el('span', { class: 'team-pill t' + tm.team, text: `${t('team.' + tm.team)} · ${tm.score}` }))));
    for (const p of ranking.players) {
      const skin = skinById(p.skin); const tc = ranking.teams ? TEAM_COLORS[p.team & 1] : null;
      rk.appendChild(el('li', { class: myIds.includes(p.id) ? 'me' : '' },
        el('span', { class: 'place', text: String(p.place) }),
        el('i', { class: 'swatch', style: `background:linear-gradient(90deg,${(tc || skin).a},${(tc || skin).b})` }),
        el('span', { class: 'name', text: p.name + (p.bot ? ` · ${t('bot.' + p.bot)}` : '') }),
        el('small', { text: t('res.kd', { k: p.kills, d: p.deaths, len: p.maxLen }) }),
        el('b', { text: String(p.score) })));
    }
  }
  const nw = $('res-new'); nw.textContent = '';
  if (res) {
    for (const [k, v] of Object.entries(res.records || {})) nw.appendChild(el('span', { class: 'pill good', text: t('rec.' + k, { v }) }));
    for (const id of res.unlocked || []) nw.appendChild(el('span', { class: 'pill gold', text: t('ach.' + id + '.name') }));
  }
  const act = $('res-actions'); act.textContent = '';
  actions.forEach(([label, fn, primary]) => { const b = el('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), text: label }); b.addEventListener('click', () => { sfx.play('ui'); fn(); }); act.appendChild(b); });
  $('results').hidden = false;
  const first = act.querySelector('button'); if (first) setTimeout(() => first.focus(), 50);
}

// ------------------------------------------------------------ gösterge
function fmtTime(ticks) { const s = Math.max(0, Math.ceil(ticks / TICK_RATE)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function hud(sim, myId) {
  const s = sim.snake(myId);
  $('hud-score').textContent = s ? String(s.score) : '0';
  $('hud-len').textContent = s ? String(s.alive ? s.body.length : 0) : '0';
  const mode = sim.cfg.mode;
  const livesBox = $('hud-lives-box');
  livesBox.hidden = !(session && session.kind === 'local' && session.mode === 'classic');
  if (!livesBox.hidden) $('hud-lives').textContent = String(Math.max(0, session.lives));
  const fill = $('hud-bar-fill'); let title = ''; let sub = ''; let ratio = 0;
  if (mode === 'classic') {
    title = t('hud.level', { n: session.level });
    ratio = Math.min(1, sim.eaten / sim.cfg.goal);
    sub = sim.exitOpen ? t('hud.exitOpen') : t('hud.goal', { n: sim.eaten, goal: sim.cfg.goal });
  } else if (mode === 'endless') {
    title = t('mode.endless'); ratio = Math.min(1, sim.speedBonus / 8);
    sub = t('hud.speed', { v: (sim.cfg.speed + sim.speedBonus).toFixed(1) });
  } else {
    title = fmtTime(sim.timeLeft); ratio = sim.cfg.duration ? sim.timeLeft / sim.cfg.duration : 0;
    sub = mode === 'daily' ? t('daily.twist.' + dailyRules(session.date).twist) : sim.cfg.teams ? teamLine(sim) : '';
    if (s && !s.alive && mode === 'arena' && s.respawn) sub = t('hud.respawn', { n: Math.max(1, Math.ceil((s.respawn - sim.tick) / TICK_RATE)) });
  }
  $('hud-title').textContent = title; $('hud-sub').textContent = sub; fill.style.width = (ratio * 100).toFixed(1) + '%';
  $('hud-bar').classList.toggle('warn', mode !== 'classic' && mode !== 'endless' && sim.timeLeft < 15 * TICK_RATE);
  // güçler
  const pw = $('hud-powers'); const want = s ? POWERS.filter((k) => s.pw[k] > 0) : [];
  const key = want.map((k) => k + Math.ceil(s.pw[k] / TICK_RATE)).join();
  if (pw.dataset.key !== key) {
    pw.dataset.key = key; pw.textContent = '';
    for (const k of want) {
      const c = el('canvas', { width: 36, height: 36, 'aria-hidden': 'true' });
      const chip = el('span', { class: 'power-chip', style: `--c:${POWER_COLORS[k]}` }, c, el('span', { text: `${t('power.' + k + '.name')} ${Math.ceil(s.pw[k] / TICK_RATE)}` }));
      const ctx = c.getContext && c.getContext('2d'); if (ctx) drawPowerIcon(ctx, k, 18, 18, 30, false);
      chip.style.setProperty('--p', String(s.pw[k] / POWER_TICKS[k]));
      pw.appendChild(chip);
    }
  }
  // arena sıralaması
  const board = $('hud-board');
  if (mode === 'arena') {
    const list = sim.snakes.slice().sort((a, b) => b.score - a.score).slice(0, 5);
    const k2 = list.map((x) => x.id + x.score + (x.alive ? 1 : 0)).join();
    if (board.dataset.key !== k2) {
      board.dataset.key = k2; board.textContent = '';
      for (const x of list) {
        const skin = skinById(x.skin); const tc = sim.cfg.teams ? TEAM_COLORS[x.team & 1] : null;
        const canRep = session && session.kind === 'online' && net && !x.bot && x.id !== myId;
        const repBtn = canRep ? el('button', { type: 'button', class: 'report-btn', text: t('room.report'), 'aria-label': t('room.reportAria', { name: x.name }), 'data-report-id': x.id }) : null;
        if (repBtn) repBtn.addEventListener('click', () => { net.report(x.id); });
        board.appendChild(el('li', { class: (x.id === myId || (session && session.ids && session.ids.includes(x.id)) ? 'me' : '') + (x.alive ? '' : ' dead') }, el('i', { style: `background:${(tc || skin).a}` }), el('span', { text: x.name }), el('b', { text: String(x.score) }), repBtn));
      }
    }
    board.hidden = false;
  } else board.hidden = true;
}
function teamLine(sim) {
  const sc = [0, 1].map((tm) => sim.snakes.filter((x) => x.team === tm).reduce((a, x) => a + x.score, 0));
  return `${t('team.0')} ${sc[0]} · ${sc[1]} ${t('team.1')}`;
}

// ================================================================ çevrim içi
async function openOnline() {
  if (!G.player.name) { toast(t('room.needName'), 'bad'); show('menu', false); $('name-input').focus(); return; }
  try {
    if (G.env === 'hub') await G.rooms.openLobby();
    else { await G.rooms.create({}); onRoom(); }
  } catch (e) {
    toast(t(e && e.code === 'OFFLINE' ? 'room.offline' : 'room.fail'), 'bad');
  }
}

/** Odaya girildi: oda olayıyla ya da kurma/katılma sonucuyla; birden çok kez gelebilir. */
function onRoom() {
  if (!G.rooms.inRoom) return;
  if (!net) {
    net = new OnlineArena(G, {
      skin: P.skin,
      onChange: (m) => onMatch(m),
      onEvents: (ev) => { const f = net && net.frame(); if (f) handleEvents(f.sim, ev, [G.rooms.me]); trackOnline(ev); },
      onToast: (k, v) => { toast(t(k, v)); if (k === 'room.joined') sfx.play('join'); },
    });
    sfx.play('join');
  }
  net.start();
  const m = net.match;
  if (m && m.phase !== 'lobby') onMatch(m); else show('room');
}

function trackOnline(ev) {
  if (!session || session.kind !== 'online') return;
  const st = session.stats; const meId = G.rooms.me;
  for (const e of ev) {
    if (e.id !== meId) continue;
    if (e.e === 'eat') { if (e.k === 1) st.golds++; if (e.k !== 2) st.foods++; }
    if (e.e === 'power') st.powers.add(e.k);
  }
}

function onMatch(m) {
  if (!net) return;
  if (!m || m.phase === 'lobby') {
    session = null;
    if (screen === 'play') { closeOverlays(); show('room', false); } else if (screen === 'room') renderRoom();
    return;
  }
  if (m.phase === 'play') {
    if (!session || session.kind !== 'online' || session.round !== m.round) {
      session = { kind: 'online', round: m.round, recorded: false, stats: { foods: 0, golds: 0, powers: new Set() } };
      closeOverlays(); renderer.reset(); updateTouch();
      banner(t('room.roundStart', { n: m.round }), 1200); sfx.play('count', { go: true });
    }
    if (screen !== 'play') show('play', screen !== 'room');
    return;
  }
  if (m.phase === 'over') {
    if (!session || session.kind !== 'online') session = { kind: 'online', round: m.round, recorded: false, stats: { foods: 0, golds: 0, powers: new Set() } };
    if (screen !== 'play') show('play', false);
    onlineResults(m);
  }
}

function onlineResults(m) {
  const r = m.results; if (!r) return;
  const meId = G.rooms.me;
  const mine = r.players.find((x) => x.id === meId);
  let res = null;
  if (mine && !session.recorded) {
    session.recorded = true;
    const teamWon = r.teams ? r.teams[0].team === mine.team && r.teams[0].score > r.teams[1].score : false;
    res = commit({ mode: 'arena', score: mine.score, maxLen: mine.maxLen, foods: session.stats.foods, golds: session.stats.golds, powers: [...session.stats.powers], kills: mine.kills, deaths: mine.deaths, bestStreak: mine.bestStreak, place: mine.place, players: r.players.length, teams: Boolean(r.teams), teamWon, online: true, humans: r.players.filter((x) => !x.bot).length });
    sfx.play(mine.place === 1 || teamWon ? 'clear' : 'over');
    session.res = res;
  }
  const host = net && net.isHost;
  const teamWon = mine && r.teams ? r.teams[0].team === mine.team && r.teams[0].score > r.teams[1].score : false;
  const title = !mine ? t('res.roundOver') : r.teams ? (teamWon ? t('res.teamWin') : t('res.teamLose')) : mine.place === 1 ? t('res.win') : t('res.place', { n: mine.place });
  const actions = host
    ? [[t('room.next'), () => net.begin(), true], [t('room.toLobby'), () => net.toLobby()], [t('room.leave'), () => leaveOnline(true)]]
    : [[t('room.leave'), () => leaveOnline(true)]];
  showResults({ title, sub: host ? '' : t('room.waitNext'), ranking: r, myIds: [meId], res: session.res, actions });
}

function onlineFrame(now) {
  const f = net && net.frame();
  if (!f) return;
  renderer.draw(f.sim, f.alpha, now, { myIds: [G.rooms.me], follow: G.rooms.me });
  hud(f.sim, G.rooms.me);
}

async function leaveOnline() {
  if (net) { net.dispose(); net = null; }
  try { await G.rooms.leave(); } catch (_) { /* */ }
  session = null; closeOverlays(); show('menu', false);
}

function renderRoom() {
  if (!net) return;
  const m = net.match; const host = net.isHost; const S = net.settings;
  $('room-code').textContent = G.rooms.code || '';
  const ul = $('room-players'); ul.textContent = '';
  const ps = seated(G.rooms.players);
  ps.forEach((p, n) => {
    const skin = skinById(net.skinOf(p.id));
    const repBtn = p.id !== G.rooms.me ? el('button', { type: 'button', class: 'report-btn', text: t('room.report'), 'aria-label': t('room.reportAria', { name: p.name || '?' }), 'data-report-id': p.id }) : null;
    if (repBtn) repBtn.addEventListener('click', () => { net.report(p.id); });
    ul.appendChild(el('li', { class: (p.id === G.rooms.me ? 'me' : '') + (p.connected === false ? ' off' : '') },
      el('i', { class: 'swatch', style: `background:linear-gradient(90deg,${skin.a},${skin.b})` }),
      el('span', { class: 'name', text: p.name || '?' }),
      S.teams ? el('span', { class: 'team-pill t' + (n % 2), text: t('team.' + (n % 2)) }) : null,
      p.id === G.rooms.hostId ? el('span', { class: 'badge', text: t('room.host') }) : null,
      p.connected === false ? el('small', { text: t('room.dropped') }) : null,
      repBtn));
  });
  for (let b = 1; b <= S.bots && ps.length + b <= 10; b++) ul.appendChild(el('li', { class: 'bot' }, el('i', { class: 'swatch' }), el('span', { class: 'name', text: `BOT-${b} · ${t('bot.' + S.botLevel)}` })));
  const f = $('room-form'); f.textContent = '';
  const up = (k) => (v) => net.configure({ [k]: v });
  f.appendChild(seg(t('setup.type'), 'teams', [[false, t('setup.ffa')], [true, t('setup.teams')]], S.teams, up('teams'), !host || Boolean(net.modeLock)));
  f.appendChild(seg(t('setup.bots'), 'bots', [0, 1, 2, 3, 4, 5, 6].map((n) => [n, String(n)]), S.bots, up('bots'), !host));
  f.appendChild(seg(t('setup.botLevel'), 'botLevel', BOT_LEVELS.map((l) => [l, t('bot.' + l)]), S.botLevel, up('botLevel'), !host));
  f.appendChild(seg(t('setup.map'), 'style', styleOptions(), S.style, up('style'), !host));
  f.appendChild(seg(t('setup.minutes'), 'minutes', [2, 3, 5].map((n) => [n, t('setup.min', { n })]), S.minutes, up('minutes'), !host));
  $('room-start').hidden = !host;
  $('room-wait').hidden = host;
  if (m && m.phase === 'over' && host) $('room-start').textContent = t('room.next'); else $('room-start').textContent = t('room.start');
}

// ================================================================ kostüm, başarım, skor, yardım, ayarlar
function renderSkins() {
  const box = $('skins'); box.textContent = '';
  for (const k of SKINS) {
    const open = skinUnlocked(P, k.id);
    const c = el('canvas', { width: 220, height: 70, 'aria-hidden': 'true' });
    const card = el('button', { type: 'button', class: 'skin' + (P.skin === k.id ? ' on' : '') + (open ? '' : ' locked'), 'aria-pressed': String(P.skin === k.id), disabled: !open },
      c, el('b', { text: t('skin.' + k.id) }), el('small', { text: open ? (P.skin === k.id ? t('skins.selected') : t('skins.pattern.' + k.pattern)) : t('skins.lockedBy', { name: t('ach.' + k.unlock + '.name') }) }));
    const ctx = c.getContext && c.getContext('2d'); if (ctx) drawShowcase(ctx, 220, 70, 900, k.id, { reduced: true, cell: 15, len: 13, wave: 0.7 });
    card.addEventListener('click', () => { if (!open) return; P.skin = k.id; saveProfile(); sfx.play('ui'); if (net) net.setSkin(k.id); renderSkins(); });
    box.appendChild(card);
  }
}

function renderAch() {
  const ul = $('ach-list'); ul.textContent = '';
  const n = ACHIEVEMENTS.filter((id) => P.ach[id]).length;
  $('ach-count').textContent = `${n} / ${ACHIEVEMENTS.length}`;
  const hidden = new Set(['daily-streak-7', 'gold-10']);
  for (const id of ACHIEVEMENTS) {
    const got = Boolean(P.ach[id]); const secret = hidden.has(id) && !got;
    const skin = skinFor(id);
    ul.appendChild(el('li', { class: got ? 'got' : '' },
      el('img', { src: `assets/ach/${id}.png`, alt: '', width: 48, height: 48, loading: 'lazy' }),
      el('div', {}, el('b', { text: secret ? t('ach.secret') : t('ach.' + id + '.name') }), el('small', { text: secret ? t('ach.secretDesc') : t('ach.' + id + '.desc') }),
        skin ? el('em', { text: t('ach.unlocksSkin', { name: t('skin.' + skin) }) }) : null),
      el('span', { class: 'state', text: got ? (G.i18n.date ? G.i18n.date(new Date(P.ach[id])) : '✓') : '' })));
  }
}

let boardTab = 'classic-score';
async function renderBoard() {
  const tabs = $('board-tabs'); tabs.textContent = '';
  for (const b of LEADERBOARDS) {
    const btn = el('button', { type: 'button', role: 'tab', 'aria-selected': String(b === boardTab), text: t('board.' + b) });
    btn.addEventListener('click', () => { boardTab = b; renderBoard(); });
    tabs.appendChild(btn);
  }
  const list = $('board-list'); list.textContent = ''; $('board-note').textContent = t('board.loading');
  const mineBest = { 'classic-score': P.best.classic, 'endless-score': P.best.endless, 'arena-score': P.best.arena, longest: P.stats.longest, 'daily-streak': P.daily.bestStreak }[boardTab];
  let r = null;
  try { r = await G.scores.top(boardTab, { limit: 10 }); } catch (_) { r = null; }
  if (screen !== 'board') return;
  list.textContent = '';
  if (!r || r.local || !r.top || !r.top.length) {
    $('board-note').textContent = (r && r.local) || !r ? t('board.local', { v: mineBest || 0 }) : t('board.empty', { v: mineBest || 0 });
    return;
  }
  $('board-note').textContent = r.me ? t('board.me', { rank: r.me.rank, v: r.me.score }) : t('board.mine', { v: mineBest || 0 });
  for (const row of r.top) {
    list.appendChild(el('li', { class: r.me && r.me.rank === row.rank ? 'me' : '' },
      el('span', { class: 'place', text: String(row.rank) }),
      el('img', { src: row.avatar || 'assets/avatar.png', alt: '', width: 28, height: 28 }),
      el('span', { class: 'name', text: row.name || '?' }), el('b', { text: String(row.score) })));
  }
}

function renderHelp() {
  const h = $('help'); h.textContent = '';
  for (const k of ['goal', 'controls', 'arena', 'classic', 'daily']) h.appendChild(el('section', {}, el('h3', { text: t('help.' + k + '.title') }), el('p', { text: t('help.' + k + '.body') })));
  const ul = el('ul', { class: 'help-powers' });
  for (const k of POWERS) {
    const c = el('canvas', { width: 44, height: 44, 'aria-hidden': 'true' });
    const ctx = c.getContext && c.getContext('2d'); if (ctx) drawPowerIcon(ctx, k, 22, 22, 38, false);
    ul.appendChild(el('li', {}, c, el('div', {}, el('b', { text: t('power.' + k + '.name') }), el('small', { text: t('power.' + k + '.desc') }))));
  }
  h.appendChild(el('section', {}, el('h3', { text: t('help.powers.title') }), ul));
}

function renderSettings() {
  const f = $('settings-form'); f.textContent = '';
  const S = P.settings;
  const up = (k) => (v) => { S[k] = v; saveProfile(); applySettings(); renderSettings(); };
  f.appendChild(seg(t('settings.sound'), 'sound', [[true, t('on')], [false, t('off')]], S.sound, up('sound')));
  f.appendChild(seg(t('settings.fx'), 'fx', [['high', t('settings.fxHigh')], ['low', t('settings.fxLow')]], S.fx, up('fx')));
  f.appendChild(seg(t('settings.grid'), 'grid', [[true, t('on')], [false, t('off')]], S.grid, up('grid')));
  f.appendChild(seg(t('settings.dpad'), 'dpad', [['auto', t('settings.auto')], ['on', t('on')], ['off', t('off')]], S.dpad, up('dpad')));
  f.appendChild(seg(t('settings.language'), 'lang', G.i18n.languages.map((l) => [l, G.i18n.name(l)]), G.i18n.lang, (v) => G.i18n.set(v)));
  if (reduced) f.appendChild(el('p', { class: 'muted', text: t('settings.reducedOn') }));
}

boot().catch((e) => { console.error(e); const b = $('boot'); if (b) b.textContent = 'Yüklenemedi / Failed to load'; });
