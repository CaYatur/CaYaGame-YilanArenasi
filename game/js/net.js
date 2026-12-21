/*
 * Çevrim içi arena (CaYaGame SDK odaları). Model host yetkilidir:
 *  - Host simülasyonu çalıştırır (20 tik/sn) ve diğerlerine saniyede 10 tam anlık görüntü yollar.
 *  - Oyuncular yalnız yön ve koşma isteğini host'a yollar.
 *  - Host her saniye oda durumuna ('arena') sıkıştırılmış durumu yazar. Host ayrılırsa yeni host oradan sürer.
 * Oda durumu anahtarları: 'match' (lobi/oyun/bitti, ayarlar, sonuçlar), 'arena' (devir için durum),
 * 'players.<kimlik>.skin' (her oyuncunun kostümü).
 */
import { Sim, makeConfig, TICK_RATE } from './engine/sim.js';
import { ARENA_STYLES, arenaSizeFor } from './engine/maps.js';
import { BOT_LEVELS } from './engine/ai.js';

export const SNAPSHOT_EVERY = 2;              // her 2 tikte bir (10/sn)
export const PERSIST_EVERY = TICK_RATE;       // her saniye oda durumuna
export const MAX_SNAKES = 10;

export const DEFAULT_ROOM = { teams: false, bots: 2, botLevel: 'normal', style: 'pillars', minutes: 3 };

export function cleanSettings(s = {}) {
  return {
    teams: Boolean(s.teams),
    bots: Math.max(0, Math.min(6, parseInt(s.bots, 10) || 0)),
    botLevel: BOT_LEVELS.includes(s.botLevel) ? s.botLevel : 'normal',
    style: ARENA_STYLES.includes(s.style) ? s.style : 'pillars',
    minutes: [2, 3, 5].includes(Number(s.minutes)) ? Number(s.minutes) : 3,
  };
}

/** Oturan oyuncular: izleyici olmayanlar, odaya giriş sırasıyla, en çok 8. */
export function seated(players) { return players.filter((p) => !p.spectator).slice(0, 8); }

/** Takımlar: oyuncular sırayla 0, 1, 0, 1…; botlar azınlıkta kalan takıma. */
export function assignTeams(ids, bots) {
  const out = {}; const count = [0, 0];
  ids.forEach((id, n) => { out[id] = n % 2; count[n % 2]++; });
  for (let b = 0; b < bots; b++) { const t = count[0] <= count[1] ? 0 : 1; out['bot' + (b + 1)] = t; count[t]++; }
  return out;
}

/** Yeni tur için simülasyon: insanlar + botlar, harita boyu oyuncu sayısına göre. */
export function buildRound(settings, players, skinOf = () => 'mint', seed = Date.now() % 1e9) {
  const st = cleanSettings(settings);
  const humans = seated(players);
  const bots = Math.max(0, Math.min(st.bots, MAX_SNAKES - humans.length));
  const size = arenaSizeFor(humans.length + bots);
  const sim = new Sim(makeConfig('arena', { mapKey: `a:${st.style}:${size}`, teams: st.teams, minutes: st.minutes, seed }));
  const teams = assignTeams(humans.map((p) => p.id), bots);
  for (const p of humans) sim.addSnake({ id: p.id, name: p.name || '?', skin: skinOf(p.id), team: teams[p.id] });
  const botSkins = ['ember', 'violet', 'sky', 'sun', 'rose', 'lime'];
  for (let b = 1; b <= bots; b++) sim.addSnake({ id: 'bot' + b, name: 'BOT-' + b, skin: botSkins[(b - 1) % botSkins.length], team: teams['bot' + b], bot: st.botLevel });
  return sim;
}

export class OnlineArena {
  /**
   * G: CaYaGame. Olaylar: onChange(match), onFrame() (yeni görüntü), onEvents(list), onToast(key, vars).
   * clock: test için { setInterval, clearInterval, now }.
   */
  constructor(G, { skin = 'mint', onChange = () => {}, onEvents = () => {}, onToast = () => {}, clock = null } = {}) {
    this.G = G; this.skin = skin;
    this.onChange = onChange; this.onEvents = onEvents; this.onToast = onToast;
    this.clock = clock || { setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h), now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) };
    this.sim = null;          // host'ta canlı simülasyon
    this.view = null;         // istemcide son görüntüden kurulan simülasyon
    this.viewAt = 0;          // son görüntünün geldiği an
    this.loop = null;
    this.lastInput = { d: -1, b: false };
    this.offs = [];
    this.started = false;
    const on = (ev, fn) => this.offs.push(G.on(ev, fn));
    on('message', (e) => this.message(e));
    on('state', (e) => { if (e.key === 'match') this.matchChanged(); else if (e.key.startsWith('players.')) this.onChange(this.match); });
    on('player-join', (p) => this.playerJoin(p));
    on('player-update', () => this.onChange(this.match));
    on('player-disconnect', (p) => this.playerDisconnect(p));
    on('player-reconnect', (p) => this.playerReconnect(p));
    on('player-leave', (p) => this.playerLeave(p));
    on('host', (hostId) => this.hostChanged(hostId));
    on('room-sync', () => this.requestSync());
    on('net', (d) => { if (d && d.rejoined) this.requestSync(); });
    on('start', () => { if (this.isHost && (!this.match || this.match.phase === 'lobby')) this.begin(); });
  }

  get match() { return this.G.rooms.state.match || null; }
  get me() { return this.G.rooms.me; }
  get isHost() { return this.G.rooms.isHost; }
  /** Lobi oda kipini seçtiyse (ffa / teams) takım ayarı ona kilitlenir. */
  get modeLock() { const info = this.G.rooms.info; return info && (info.mode === 'ffa' || info.mode === 'teams') ? info.mode : null; }
  get settings() {
    const m = this.match; const st = cleanSettings(m ? m.settings : DEFAULT_ROOM);
    if (this.modeLock) st.teams = this.modeLock === 'teams';
    return st;
  }
  skinOf(id) { const v = this.G.rooms.state['players.' + id + '.skin']; return typeof v === 'string' ? v : 'mint'; }

  /** Odaya girildi (oda olayı ya da oda kurma/katılma sonucu). Birden çok çağrılabilir. */
  start() {
    if (!this.G.rooms.inRoom) return;
    this.G.rooms.setMyState('skin', this.skin).catch(() => {});
    if (this.isHost && !this.match) this.write({ phase: 'lobby', round: 0, settings: { ...DEFAULT_ROOM }, results: null });
    if (!this.started) {
      this.started = true;
      if (!this.isHost) this.G.rooms.send({ t: 'hello' }, { to: 'host' }).catch(() => {});
    }
    this.hostChanged();
    this.onChange(this.match);
  }

  write(m) { return this.G.rooms.setState('match', m).catch(() => {}); }

  setSkin(skin) { this.skin = skin; if (this.G.rooms.inRoom) this.G.rooms.setMyState('skin', skin).catch(() => {}); }

  /** Yalnız host, lobide: oda ayarları. */
  configure(patch) {
    const m = this.match;
    if (!this.isHost || !m || m.phase === 'play') return false;
    const next = cleanSettings({ ...m.settings, ...patch });
    if (this.modeLock) next.teams = this.modeLock === 'teams';
    this.write({ ...m, settings: next });
    return true;
  }

  /** Yalnız host: turu başlatır (lobide ya da tur bitince). */
  begin() {
    const m = this.match;
    if (!this.isHost || (m && m.phase === 'play')) return false;
    const settings = this.settings;
    this.sim = buildRound(settings, this.G.rooms.players, (id) => this.skinOf(id));
    if (this.G.rooms.setProps) this.G.rooms.setProps({ started: true }).catch(() => {});
    this.write({ phase: 'play', round: (m ? m.round : 0) + 1, settings, results: null, startedAt: Date.now() });
    this.persist();
    this.run();
    return true;
  }

  /** Yalnız host: lobiye döner. */
  toLobby() {
    const m = this.match;
    if (!this.isHost || !m) return false;
    this.halt(); this.sim = null;
    this.write({ ...m, phase: 'lobby', results: null });
    // Lobiye dönüldü: oda sitede yeniden "Bekliyor" görünsün
    if (this.G.rooms.setProps) this.G.rooms.setProps({ started: false }).catch(() => {});
    return true;
  }

  matchChanged() {
    const m = this.match;
    if (!m || m.phase !== 'play') { if (!this.isHost) this.view = null; }
    if (m && m.phase === 'play' && this.isHost && !this.sim) this.resume();
    this.onChange(m);
  }

  hostChanged(hostId) {
    if (!this.G.rooms.inRoom) return;
    const m = this.match;
    const resumed = this.isHost && m && m.phase === 'play' && !this.sim;
    if (this.isHost) {
      if (resumed) this.resume();
    } else if (this.loop) { this.halt(); this.sim = null; }
    if (hostId && !resumed) {
      const hp = this.G.rooms.players.find((x) => x.id === hostId);
      if (hp) this.onToast('room.hostChanged', { name: hp.name || '?' });
    }
    this.onChange(m);
  }

  requestSync() {
    if (!this.G.rooms.inRoom) return;
    this.lastInput = { d: -1, b: false };
    if (this.isHost) {
      const m = this.match;
      if (m && m.phase === 'play' && !this.sim) this.resume();
    } else {
      this.G.rooms.send({ t: 'hello' }, { to: 'host' }).catch(() => {});
    }
    this.onChange(this.match);
  }

  report(playerId) {
    if (!playerId || playerId === this.me || !this.G.rooms || typeof this.G.rooms.report !== 'function') return Promise.resolve(false);
    try { return Promise.resolve(this.G.rooms.report(playerId)).catch(() => false); }
    catch (_) { return Promise.resolve(false); }
  }

  playerDisconnect(p) {
    if (this.isHost && this.sim && p && p.id) this.sim.input(p.id, undefined, false);
    this.onChange(this.match);
  }

  playerReconnect(p) {
    if (p && p.id !== this.me) this.onToast('room.reconnected', { name: p.name || '?' });
    if (this.isHost && this.sim && this.sim.phase === 'play' && p && p.id) {
      if (!p.spectator && !this.sim.snake(p.id)) this.addLate(this.sim, p);
      this.G.rooms.send({ t: 's', d: this.sim.snapshot(), ev: [] }, { to: p.id }).catch(() => {});
    }
    this.onChange(this.match);
  }

  /** Yeni host: oda durumundaki son kayıttan sürdürür; kayıt yoksa turu yeniden kurar. */
  resume() {
    const saved = this.G.rooms.state.arena;
    let sim = null;
    try { if (saved) sim = Sim.restore(saved); } catch (_) { sim = null; }
    if (!sim) { sim = buildRound(this.settings, this.G.rooms.players, (id) => this.skinOf(id)); }
    const here = new Set(this.G.rooms.players.map((p) => p.id));
    for (const s of sim.snakes.slice()) if (!s.bot && !here.has(s.id)) sim.removeSnake(s.id);
    for (const p of seated(this.G.rooms.players)) if (!sim.snake(p.id)) this.addLate(sim, p);
    sim.events = [];
    this.sim = sim;
    if (sim.phase === 'play') { this.onToast('room.resumed', {}); this.run(); } else this.finish();
  }

  addLate(sim, p) {
    if (sim.snakes.length >= MAX_SNAKES) {
      const bot = sim.snakes.find((s) => s.bot);
      if (!bot) return;
      sim.removeSnake(bot.id);
    }
    const counts = [0, 1].map((t) => sim.snakes.filter((s) => s.team === t).length);
    const was = sim.away[p.id];
    sim.addSnake({ id: p.id, name: p.name || '?', skin: this.skinOf(p.id), team: was ? was.team : counts[0] <= counts[1] ? 0 : 1 });
  }

  playerJoin(p) {
    this.onToast('room.joined', { name: p.name || '?' });
    if (this.isHost && this.sim && this.sim.phase === 'play' && !p.spectator && !this.sim.snake(p.id)) this.addLate(this.sim, p);
    this.onChange(this.match);
  }

  playerLeave(p) {
    this.onToast('room.left', { name: p.name || '?' });
    if (this.isHost && this.sim) this.sim.removeSnake(p.id);
    this.onChange(this.match);
  }

  run() {
    this.halt();
    let last = this.clock.now(); let acc = 0;
    const dt = 1000 / TICK_RATE;
    this.loop = this.clock.setInterval(() => {
      const now = this.clock.now();
      acc += Math.min(250, now - last); last = now;
      let n = 0;
      while (acc >= dt && n < 5) { acc -= dt; n++; this.tickHost(); if (!this.loop) return; }
      this.hostAlpha = acc / dt;
    }, dt / 2);
  }

  halt() { if (this.loop) { this.clock.clearInterval(this.loop); this.loop = null; } }

  tickHost() {
    const sim = this.sim;
    if (!sim) return;
    sim.step();
    const ev = sim.drainEvents();
    if (ev.length) this.onEvents(ev);
    this.pending = (this.pending || []).concat(ev);
    if (sim.tick % SNAPSHOT_EVERY === 0 || sim.phase !== 'play') {
      const evs = this.pending.map((e) => (e.e === 'die' ? { ...e, body: e.body.slice(0, 30) } : e));
      this.pending = [];
      this.G.rooms.send({ t: 's', d: sim.snapshot(), ev: evs }, { to: 'others' }).catch(() => {});
    }
    if (sim.tick % PERSIST_EVERY === 0) this.persist();
    if (sim.phase !== 'play') this.finish();
  }

  persist() { if (this.sim) this.G.rooms.setState('arena', this.sim.snapshot()).catch(() => {}); }

  finish() {
    this.halt();
    const m = this.match || {};
    this.persist();
    this.write({ ...m, phase: 'over', results: this.sim.results() });
  }

  message({ from, data }) {
    if (!data || typeof data !== 'object') return;
    if (data.t === 's') {
      if (this.isHost) return;
      try { this.view = Sim.restore(data.d); this.viewAt = this.clock.now(); } catch (_) { return; }
      if (Array.isArray(data.ev) && data.ev.length) this.onEvents(data.ev);
      return;
    }
    if (!this.isHost) return;
    if (data.t === 'in' && this.sim) { this.sim.input(from, Number.isInteger(data.d) ? data.d : undefined, data.b); return; }
    if (data.t === 'hello') {
      const m = this.match;
      if (m) this.write(m);
      if (this.sim) this.G.rooms.send({ t: 's', d: this.sim.snapshot(), ev: [] }, { to: from }).catch(() => {});
    }
  }

  /** Oyuncunun girdisi. Host doğrudan uygular, diğerleri host'a yollar (yalnız değişince). */
  input(dir, boost) {
    if (this.isHost) { if (this.sim) this.sim.input(this.me, dir, boost); return; }
    const b = Boolean(boost);
    if ((dir === undefined || dir === null || dir < 0) && b === this.lastInput.b) return;
    this.lastInput = { d: dir ?? -1, b };
    const msg = { t: 'in', b };
    if (dir !== undefined && dir !== null && dir >= 0) msg.d = dir;
    this.G.rooms.send(msg, { to: 'host' }).catch(() => {});
  }

  /** Çizim için: simülasyon ve tik kesri (0..1+). */
  frame() {
    if (this.isHost && this.sim) return { sim: this.sim, alpha: this.hostAlpha || 0 };
    if (this.view) return { sim: this.view, alpha: Math.min(2, (this.clock.now() - this.viewAt) / (1000 / TICK_RATE)) };
    return null;
  }

  dispose() { this.halt(); this.offs.forEach((f) => f()); this.offs = []; }
}
