/*
 * Yılan Arenası simülasyonu: ızgara tabanlı, sabit tik (20/sn), host yetkili.
 * Aynı sınıf tek oyunculu kiplerde tarayıcıda, çok oyunculuda host'ta çalışır.
 * Bütün durum snapshot() ile küçük bir nesneye döner; restore() ile başka bir host kaldığı yerden sürer.
 */
import { Rng } from './rng.js';
import { buildMap, step, stepRaw, dirBetween, blocked, opposite } from './maps.js';
import { decide } from './ai.js';

export const TICK_RATE = 20;
export const POWERS = ['speed', 'shield', 'ghost', 'magnet', 'double'];
export const POWER_TICKS = { speed: 6 * TICK_RATE, shield: 15 * TICK_RATE, ghost: 5 * TICK_RATE, magnet: 8 * TICK_RATE, double: 10 * TICK_RATE };
/** Yem türleri: 0 normal, 1 altın, 2 dökülen (ölen ya da koşan yılandan). */
export const FOOD = [{ grow: 1, pts: 10 }, { grow: 3, pts: 50 }, { grow: 1, pts: 4 }];
export const START_LEN = 4;
export const MIN_BOOST_LEN = 6;
export const BOOST_COST_TICKS = 8;     // koşarken her 0,4 sn'de bir halka dökülür
export const SPAWN_SHIELD_TICKS = 2 * TICK_RATE;
export const RESPAWN_TICKS = 3 * TICK_RATE;
export const MAX_LEN = 400;
export const MAX_FOODS = 260;
const MAX_SPEED = TICK_RATE;

export const MODES = ['classic', 'endless', 'daily', 'arena'];

/** Kip başına varsayılan ayarlar. */
export function makeConfig(mode, opts = {}) {
  const base = { mode, mapKey: 'e', seed: 1, speed: 8, duration: 0, teams: false, respawn: false, items: false, maxItems: 0, boost: false, foods: 1, gold: 0.15, goal: 0, ramp: 0, points: 1 };
  if (mode === 'classic') {
    const level = Math.max(1, opts.level || 1);
    const m = buildMap('c:' + level);
    return { ...base, mapKey: m.key, speed: m.level.speed, goal: m.level.goal, points: level, gold: 0.18, seed: opts.seed ?? level * 7919, ...opts.override };
  }
  if (mode === 'endless') return { ...base, mapKey: 'e', speed: 7, ramp: 0.35, gold: 0.2, items: true, maxItems: 1, foods: 2, seed: opts.seed ?? Date.now() % 1e9, ...opts.override };
  if (mode === 'daily') {
    const m = buildMap('d:' + opts.date);
    const r = m.rules;
    return {
      ...base, mapKey: m.key, seed: r.seed, speed: r.speed, duration: r.duration * TICK_RATE,
      items: r.twist === 'powers', maxItems: r.twist === 'powers' ? 3 : 0, gold: r.twist === 'gold-rush' ? 0.6 : 0.15, foods: r.twist === 'gold-rush' ? 3 : 2, ...opts.override,
    };
  }
  // arena
  return {
    ...base, mapKey: opts.mapKey || 'a:open:1', speed: 8, duration: (opts.minutes || 3) * 60 * TICK_RATE, teams: Boolean(opts.teams),
    respawn: true, items: opts.items !== false, maxItems: 3, boost: true, foods: 10, perSnake: 2, gold: 0.08, seed: opts.seed ?? Date.now() % 1e9, ...opts.override,
  };
}

function freshPowers() { return { speed: 0, shield: 0, ghost: 0, magnet: 0, double: 0 }; }

export class Sim {
  constructor(cfg) {
    this.cfg = { ...cfg };
    this.map = buildMap(cfg.mapKey);
    this.rng = new Rng(cfg.seed);
    this.tick = 0;
    this.phase = 'play';          // play | over | dead | clear
    this.timeLeft = cfg.duration || 0;
    this.snakes = [];
    this.foods = [];              // { i, k, x (bitiş tiki ya da 0) }
    this.items = [];              // { i, k (POWERS sırası), x }
    this.eaten = 0;               // klasik: hedef sayacı
    this.exitOpen = false;
    this.itemTimer = 5 * TICK_RATE;
    this.speedBonus = 0;          // sonsuz kip hızlanması
    this.away = {};               // ayrılan oyuncuların tur kaydı: aynı kimlikle dönünce puanı geri gelir
    this.events = [];
  }

  // ---------------------------------------------------------------- yılanlar
  addSnake({ id, name = '', skin = 'mint', team = 0, bot = null }) {
    let s = this.snake(id);
    if (s) { Object.assign(s, { name, skin, team, bot }); return s; }
    s = {
      id: String(id), name: String(name).slice(0, 24), skin, team: team | 0, bot,
      body: [], dir: 1, q: [], acc: 0, alive: false, respawn: 0, grow: 0, score: 0, kills: 0, deaths: 0, maxLen: 0,
      inv: 0, boost: false, boostAcc: 0, pw: freshPowers(), lastTail: -1, streak: 0, ate: 0, bestStreak: 0,
    };
    const back = !bot && this.away[s.id];
    if (back) { Object.assign(s, back); delete this.away[s.id]; }
    this.snakes.push(s);
    this.spawn(s);
    return s;
  }

  removeSnake(id) {
    const s = this.snake(id);
    if (!s) return;
    if (s.alive) this.dropBody(s);
    if (!s.bot) this.away[s.id] = { score: s.score, kills: s.kills, deaths: s.deaths, maxLen: s.maxLen, team: s.team, ate: s.ate, bestStreak: s.bestStreak };
    this.snakes = this.snakes.filter((x) => x !== s);
    this.events.push({ e: 'leave', id: s.id });
  }

  snake(id) { return this.snakes.find((s) => s.id === String(id)) || null; }

  /** Yön isteği: geri dönüş ve aynı yön yok sayılır; en çok 3 dönüş sıraya girer. */
  input(id, dir, boost) {
    const s = this.snake(id);
    if (!s) return;
    if (boost !== undefined) s.boost = Boolean(boost);
    if (dir === undefined || dir === null || dir < 0 || dir > 3) return;
    const last = s.q.length ? s.q[s.q.length - 1] : s.dir;
    if (dir === last || dir === opposite(last)) return;
    if (s.q.length < 3) s.q.push(dir);
  }

  occupied() {
    const occ = new Int16Array(this.map.w * this.map.h).fill(-1);
    this.snakes.forEach((s, n) => { if (s.alive) for (const c of s.body) if (occ[c] < 0) occ[c] = n; });
    return occ;
  }

  freeCell(occ, { awayFrom = null, minDist = 0, tries = 300 } = {}) {
    const m = this.map; const N = m.w * m.h;
    const taken = new Set(this.foods.map((f) => f.i).concat(this.items.map((it) => it.i)));
    for (let t = 0; t < tries; t++) {
      const i = this.rng.int(N);
      if (blocked(m, i) || occ[i] >= 0 || taken.has(i) || i === m.exit) continue;
      if (awayFrom && minDist && awayFrom.some((h) => this.dist(h, i) < minDist)) continue;
      return i;
    }
    return -1;
  }

  dist(a, b) {
    const { w, h, wrap } = this.map;
    let dx = Math.abs((a % w) - (b % w)); let dy = Math.abs(((a / w) | 0) - ((b / w) | 0));
    if (wrap) { dx = Math.min(dx, w - dx); dy = Math.min(dy, h - dy); }
    return dx + dy;
  }

  spawn(s) {
    const m = this.map;
    const occ = this.occupied();
    const heads = this.snakes.filter((o) => o.alive && o !== s).map((o) => o.body[0]);
    let start = null;
    if (this.cfg.mode !== 'arena' || (!heads.length && this.snakes.length <= 1)) start = m.spawn;
    for (let t = 0; !start && t < 400; t++) {
      const i = this.rng.int(m.w * m.h);
      if (blocked(m, i) || occ[i] >= 0) continue;
      if (heads.some((h) => this.dist(h, i) < 8)) continue;
      const d = this.rng.int(4);
      let ok = true; let c = i;
      for (let k = 0; k < 6 && ok; k++) { c = stepRaw(m, c, d); if (blocked(m, c) || occ[c] >= 0) ok = false; }
      c = i;
      for (let k = 1; k < START_LEN && ok; k++) { c = stepRaw(m, c, opposite(d)); if (blocked(m, c) || occ[c] >= 0) ok = false; }
      if (ok) start = { i, dir: d };
    }
    if (!start) start = m.spawn;
    const body = [start.i]; let c = start.i;
    for (let k = 1; k < START_LEN; k++) { c = stepRaw(m, c, opposite(start.dir)); if (c < 0) break; body.push(c); }
    Object.assign(s, {
      body, dir: start.dir, q: [], acc: 0, alive: true, respawn: 0, grow: 0, boost: false, boostAcc: 0,
      pw: freshPowers(), lastTail: -1, streak: 0, inv: this.cfg.respawn ? SPAWN_SHIELD_TICKS : 0,
    });
    s.maxLen = Math.max(s.maxLen, body.length);
    this.events.push({ e: 'spawn', id: s.id, at: start.i });
  }

  speedOf(s) {
    let v = this.cfg.speed + this.speedBonus;
    if (s.pw.speed > 0) v *= 1.45;
    if (this.boosting(s)) v *= 1.7;
    return Math.min(MAX_SPEED, v);
  }

  boosting(s) { return this.cfg.boost && s.boost && s.body.length > MIN_BOOST_LEN; }

  /** İki yılan çarpışmadan geçebilir mi (s'nin başı o'nun gövdesine girerken). */
  passes(s, o) {
    if (s.pw.ghost > 0 || s.inv > 0 || o.inv > 0) return true;
    return this.cfg.teams && s !== o && s.team === o.team;
  }

  // ---------------------------------------------------------------- tik
  step() {
    if (this.phase !== 'play') return;
    this.tick++;
    const m = this.map;
    const movers = [];

    for (const s of this.snakes) {
      if (!s.alive) {
        if (this.cfg.respawn && s.respawn && this.tick >= s.respawn) this.spawn(s);
        continue;
      }
      for (const k of POWERS) if (s.pw[k] > 0) { s.pw[k]--; if (!s.pw[k] && k !== 'shield') this.events.push({ e: 'pw-end', id: s.id, k }); }
      if (s.inv > 0) s.inv--;
      if (this.boosting(s)) {
        if (++s.boostAcc >= BOOST_COST_TICKS) {
          s.boostAcc = 0;
          if (s.grow > 0) s.grow--;
          else { const tail = s.body.pop(); this.addFood(tail, 2, 0); }
        }
      } else s.boostAcc = 0;
      s.acc += this.speedOf(s) / TICK_RATE;
      if (s.acc >= 1) {
        s.acc -= 1;
        if (s.bot) { const d = decide(this, s); if (d !== null && d !== undefined) this.input(s.id, d); }
        movers.push(s);
      }
    }

    // hedef hücreler
    const target = new Map();
    for (const s of movers) {
      if (s.q.length) s.dir = s.q.shift();
      target.set(s, step(m, s.body[0], s.dir));
    }
    // bu tik çekilen kuyruklar boşalır
    const occ = new Int16Array(m.w * m.h).fill(-1);
    this.snakes.forEach((s, n) => {
      if (!s.alive) return;
      const vacate = target.has(s) && s.grow === 0;
      const len = vacate ? s.body.length - 1 : s.body.length;
      for (let k = 0; k < len; k++) { const c = s.body[k]; if (occ[c] < 0) occ[c] = n; }
    });

    const dead = new Map();   // yılan -> öldüren (ya da null)
    const kill = (s, by) => { if (!dead.has(s)) dead.set(s, by); };
    const useShield = (s) => { if (s.pw.shield > 0) { s.pw.shield = 0; s.pw.ghost = Math.max(s.pw.ghost, 30); this.events.push({ e: 'shield', id: s.id }); return true; } return false; };

    // yer değiştiren başlar (A, B'nin başına; B, A'nın başına): kafa kafaya sayılır
    const swaps = [];
    for (const s of movers) for (const o of movers) {
      if (s.id < o.id && target.get(s) === o.body[0] && target.get(o) === s.body[0]) swaps.push([s, o]);
    }
    const inSwap = new Set(swaps.flat());
    for (const s of movers) {
      let t = target.get(s);
      if (t < 0 || m.walls[t]) {
        if (!useShield(s)) { kill(s, null); continue; }
        // kalkan duvardan sektirir: boş bir yana döner
        const alt = [(s.dir + 1) & 3, (s.dir + 3) & 3].map((d) => [d, step(m, s.body[0], d)]).find(([, c]) => c >= 0 && !m.walls[c] && occ[c] < 0);
        if (alt) { s.dir = alt[0]; t = alt[1]; target.set(s, t); } else { target.set(s, s.body[0]); continue; }
      }
      if (inSwap.has(s)) continue;
      const n = occ[t];
      if (n >= 0) {
        const o = this.snakes[n];
        if (this.passes(s, o)) continue;
        if (useShield(s)) continue;
        kill(s, o === s ? null : o);
      }
    }
    // kafa kafaya: aynı hücreye giren ya da yer değiştiren başlar
    const alive = movers.filter((s) => !dead.has(s) && target.get(s) !== s.body[0]);
    const groups = new Map();
    for (const s of alive) { const t = target.get(s); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(s); }
    for (const [s, o] of swaps) if (!dead.has(s) && !dead.has(o)) groups.set(-1 - groups.size, [s, o]);
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const solid = g.filter((s) => !g.every((o) => o === s || this.passes(s, o)));
      if (solid.length < 2) continue;
      const shielded = solid.filter((s) => s.pw.shield > 0);
      shielded.forEach(useShield);
      const rest = solid.filter((s) => !shielded.includes(s));
      if (!rest.length) continue;
      const maxLen = Math.max(...solid.map((s) => s.body.length));
      const winners = solid.filter((s) => s.body.length === maxLen);
      const winner = winners.length === 1 ? winners[0] : null;
      for (const s of rest) if (s !== winner) kill(s, winner);
    }

    // hareket
    for (const s of movers) {
      if (dead.has(s)) continue;
      const t = target.get(s);
      if (t === s.body[0]) continue; // kalkan duvarda durdurdu
      s.body.unshift(t);
      if (s.grow > 0) { s.grow--; s.lastTail = -1; } else s.lastTail = s.body.pop();
      if (s.body.length > MAX_LEN) s.body.length = MAX_LEN;
      s.maxLen = Math.max(s.maxLen, s.body.length);
    }
    for (const [s, by] of dead) this.die(s, by);

    // yeme, güç, kapı
    const foodAt = new Map(this.foods.map((f, n) => [f.i, n]));
    const eatenIdx = new Set();
    for (const s of movers) {
      if (!s.alive) continue;
      const h = s.body[0];
      const fi = foodAt.get(h);
      if (fi !== undefined && !eatenIdx.has(fi)) { eatenIdx.add(fi); this.eat(s, this.foods[fi]); }
      const ii = this.items.findIndex((it) => it.i === h);
      if (ii >= 0) { const it = this.items.splice(ii, 1)[0]; this.power(s, POWERS[it.k]); }
      if (this.cfg.mode === 'classic' && this.exitOpen && h === m.exit) { this.phase = 'clear'; this.events.push({ e: 'clear', id: s.id }); }
    }
    if (eatenIdx.size) this.foods = this.foods.filter((_, n) => !eatenIdx.has(n));

    // mıknatıs: yakındaki yemler başa doğru kayar
    if (this.tick % 2 === 0) for (const s of this.snakes) if (s.alive && s.pw.magnet > 0) this.pull(s);

    this.maintain();
    if (this.cfg.duration) {
      this.timeLeft--;
      if (this.timeLeft <= 0) { this.timeLeft = 0; this.phase = 'over'; this.events.push({ e: 'time' }); }
    }
  }

  eat(s, f) {
    const kind = FOOD[f.k] || FOOD[0];
    const mul = (s.pw.double > 0 ? 2 : 1) * (this.cfg.points || 1);
    s.grow += kind.grow;
    s.score += kind.pts * mul;
    s.ate++;
    this.events.push({ e: 'eat', id: s.id, k: f.k, at: f.i });
    if (f.k !== 2) {
      this.eaten++;
      if (this.cfg.ramp && this.eaten % 5 === 0) this.speedBonus = Math.min(8, this.speedBonus + this.cfg.ramp * 2);
      if (this.cfg.goal && !this.exitOpen && this.eaten >= this.cfg.goal) { this.exitOpen = true; this.events.push({ e: 'exit', at: this.map.exit }); }
    }
  }

  power(s, k) {
    if (!POWERS.includes(k)) return;
    s.pw[k] = POWER_TICKS[k];
    s.score += 15 * (this.cfg.points || 1);
    this.events.push({ e: 'power', id: s.id, k, at: s.body[0] });
  }

  pull(s) {
    const h = s.body[0]; const m = this.map;
    const occ = this.occupied();
    const taken = new Set(this.foods.map((f) => f.i));
    for (const f of this.foods) {
      const d = this.dist(f.i, h);
      if (d > 6 || d < 1) continue;
      // başa yaklaştıran ilk boş adım
      let best = -1; let bestD = d;
      for (let k = 0; k < 4; k++) {
        const n = stepRaw(m, f.i, k);
        if (n < 0 || blocked(m, n) || taken.has(n) || (occ[n] >= 0 && n !== h)) continue;
        const nd = this.dist(n, h);
        if (nd < bestD) { bestD = nd; best = n; }
      }
      if (best >= 0) { taken.delete(f.i); taken.add(best); f.i = best; }
    }
  }

  die(s, by) {
    this.events.push({ e: 'die', id: s.id, by: by ? by.id : null, body: s.body.slice(0, 60) });
    s.alive = false; s.deaths++; s.streak = 0; s.inv = 0;
    if (by) {
      by.kills++; by.streak++; by.bestStreak = Math.max(by.bestStreak, by.streak);
      by.score += 100 + 4 * s.body.length;
      this.events.push({ e: 'kill', id: by.id, victim: s.id });
    }
    this.dropBody(s);
    s.body = []; s.q = []; s.lastTail = -1;
    if (this.cfg.respawn) s.respawn = this.tick + RESPAWN_TICKS;
    else if (this.cfg.mode !== 'arena') { this.phase = 'dead'; }
  }

  dropBody(s) {
    const stride = s.body.length > 30 ? 2 : 1;
    for (let k = 0; k < s.body.length; k += stride) this.addFood(s.body[k], 2, this.tick + 20 * TICK_RATE);
  }

  addFood(i, k, expire) {
    if (i < 0 || blocked(this.map, i) || this.foods.length >= MAX_FOODS) return false;
    if (this.foods.some((f) => f.i === i)) return false;
    this.foods.push({ i, k, x: expire || 0 });
    return true;
  }

  maintain() {
    // süresi dolanlar
    if (this.tick % 10 === 0) {
      this.foods = this.foods.filter((f) => !f.x || f.x > this.tick);
      this.items = this.items.filter((it) => it.x > this.tick);
    }
    const regular = this.foods.filter((f) => f.k === 0).length;
    const alive = this.snakes.filter((s) => s.alive);
    const want = this.cfg.foods + (this.cfg.perSnake || 0) * this.snakes.length;
    if (regular < want) {
      const occ = this.occupied();
      const i = this.freeCell(occ, { awayFrom: alive.map((s) => s.body[0]), minDist: 2 });
      if (i >= 0) {
        this.foods.push({ i, k: 0, x: 0 });
        // ara sıra kısa süreli altın yem
        if (this.rng.chance(this.cfg.gold) && !this.foods.some((f) => f.k === 1)) {
          const g = this.freeCell(occ, { awayFrom: alive.map((s) => s.body[0]), minDist: 4 });
          if (g >= 0) this.foods.push({ i: g, k: 1, x: this.tick + 8 * TICK_RATE });
        }
      }
    }
    if (this.cfg.items && this.items.length < this.cfg.maxItems && --this.itemTimer <= 0) {
      this.itemTimer = (5 + this.rng.int(6)) * TICK_RATE;
      const i = this.freeCell(this.occupied(), { awayFrom: alive.map((s) => s.body[0]), minDist: 4 });
      if (i >= 0) { const k = this.rng.int(POWERS.length); this.items.push({ i, k, x: this.tick + 14 * TICK_RATE }); this.events.push({ e: 'item', at: i, k }); }
    }
  }

  drainEvents() { const e = this.events; this.events = []; return e; }

  /** Sıralama: puana, sonra leşe, sonra uzunluğa göre. Takım kipinde takım toplamları da döner. */
  results() {
    const list = this.snakes.map((s) => ({ id: s.id, name: s.name, skin: s.skin, team: s.team, bot: s.bot, score: s.score, kills: s.kills, deaths: s.deaths, maxLen: s.maxLen, len: s.alive ? s.body.length : 0, bestStreak: s.bestStreak, ate: s.ate }));
    list.sort((a, b) => b.score - a.score || b.kills - a.kills || b.maxLen - a.maxLen || (a.id < b.id ? -1 : 1));
    list.forEach((r, n) => { r.place = n + 1; });
    const teams = this.cfg.teams ? [0, 1].map((t) => ({ team: t, score: list.filter((r) => r.team === t).reduce((a, r) => a + r.score, 0) })) : null;
    if (teams) teams.sort((a, b) => b.score - a.score);
    return { players: list, teams };
  }

  // ---------------------------------------------------------------- kayıt / aktarım
  snapshot() {
    const m = this.map;
    return {
      v: 1, c: this.cfg, t: this.tick, ph: this.phase, r: this.rng.s, tl: this.timeLeft, e: this.eaten, xo: this.exitOpen ? 1 : 0, it: this.itemTimer, sb: this.speedBonus,
      s: this.snakes.map((s) => [
        s.id, s.name, s.skin, s.team, s.bot || 0, s.alive ? 1 : 0, s.dir, s.q.join(''), Math.round(s.acc * 1000), s.grow, s.score, s.kills, s.deaths, s.maxLen,
        s.respawn, s.inv, s.boost ? 1 : 0, s.boostAcc, s.pw.speed, s.pw.shield, s.pw.ghost, s.pw.magnet, s.pw.double, s.lastTail, s.streak, s.ate, s.bestStreak,
        encodeBody(m, s.body),
      ]),
      f: this.foods.flatMap((f) => [f.i, f.k, f.x]),
      i: this.items.flatMap((it) => [it.i, it.k, it.x]),
      aw: this.away,
    };
  }

  static restore(d) {
    if (!d || d.v !== 1) throw new Error('BAD_SNAPSHOT');
    const sim = new Sim(d.c);
    sim.tick = d.t; sim.phase = d.ph; sim.rng.s = d.r >>> 0; sim.timeLeft = d.tl; sim.eaten = d.e; sim.exitOpen = Boolean(d.xo); sim.itemTimer = d.it; sim.speedBonus = d.sb || 0;
    sim.snakes = d.s.map((a) => ({
      id: String(a[0]), name: a[1], skin: a[2], team: a[3], bot: a[4] || null, alive: Boolean(a[5]), dir: a[6], q: String(a[7] || '').split('').filter(Boolean).map(Number),
      acc: a[8] / 1000, grow: a[9], score: a[10], kills: a[11], deaths: a[12], maxLen: a[13], respawn: a[14], inv: a[15], boost: Boolean(a[16]), boostAcc: a[17],
      pw: { speed: a[18], shield: a[19], ghost: a[20], magnet: a[21], double: a[22] }, lastTail: a[23], streak: a[24], ate: a[25], bestStreak: a[26],
      body: decodeBody(sim.map, a[27]),
    }));
    sim.away = d.aw && typeof d.aw === 'object' ? { ...d.aw } : {};
    for (let n = 0; n + 2 < d.f.length; n += 3) sim.foods.push({ i: d.f[n], k: d.f[n + 1], x: d.f[n + 2] });
    for (let n = 0; n + 2 < d.i.length; n += 3) sim.items.push({ i: d.i[n], k: d.i[n + 1], x: d.i[n + 2] });
    return sim;
  }
}

/** Gövde sıkıştırma: baş hücresi, sonra koşular (yön*1000+uzunluk); komşu olmayan geçiş (kapı) için -(hücre+1). */
export function encodeBody(map, body) {
  if (!body.length) return [];
  const out = [body[0]]; let runDir = -1; let run = 0;
  const flush = () => { if (run) out.push(runDir * 1000 + run); run = 0; runDir = -1; };
  for (let k = 1; k < body.length; k++) {
    const d = dirBetween(map, body[k - 1], body[k]);
    if (d < 0) { flush(); out.push(-(body[k] + 1)); continue; }
    if (d === runDir && run < 999) run++; else { flush(); runDir = d; run = 1; }
  }
  flush();
  return out;
}

export function decodeBody(map, enc) {
  if (!enc || !enc.length) return [];
  let cur = enc[0]; const out = [cur];
  for (let k = 1; k < enc.length; k++) {
    const v = enc[k];
    if (v < 0) { cur = -v - 1; out.push(cur); continue; }
    const d = Math.floor(v / 1000); const n = v % 1000;
    for (let j = 0; j < n; j++) { cur = stepRaw(map, cur, d); out.push(cur); }
  }
  return out;
}
