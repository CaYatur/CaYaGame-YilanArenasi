/*
 * Yapay zekâ yılanlar. Her hamle öncesi üç yön (düz, sağ, sol) puanlanır:
 *  - ölümcül hücre (duvar, gövde) en kötüsü,
 *  - önündeki serbest alan gövdesinden küçükse kapana girer (taşma doldurma ile ölçülür),
 *  - kendinden uzun bir başın yanına girmek risklidir,
 *  - en yakın değerli yeme (ya da güce) giden yolun ilk adımı ödüllendirilir,
 *  - Zor düzey kendinden kısa rakiplerin önünü keser ve koşar.
 * Düzeyler: easy, normal, hard.
 */
import { step, blocked } from './maps.js';

const LEVELS = {
  easy: { noise: 140, mistake: 0.1, space: false, risk: false, hunt: false, reach: 260 },
  normal: { noise: 40, mistake: 0.02, space: true, risk: true, hunt: false, reach: 500 },
  hard: { noise: 10, mistake: 0, space: true, risk: true, hunt: true, reach: 900 },
};
export const BOT_LEVELS = Object.keys(LEVELS);

function passable(sim, s, occ, c, tail) {
  if (c < 0 || blocked(sim.map, c)) return false;
  const n = occ[c];
  if (n < 0 || c === tail) return true;
  return sim.passes(s, sim.snakes[n]);
}

/** Baştan genişlik öncelikli arama: uzaklıklar ve her hücreye ilk adım yönü. */
function bfs(sim, s, occ, tail, limit) {
  const m = sim.map; const N = m.w * m.h;
  const dist = new Int16Array(N).fill(-1); const first = new Int8Array(N).fill(-1);
  const head = s.body[0]; dist[head] = 0;
  const q = [head]; let seen = 0;
  for (let h = 0; h < q.length && seen < limit; h++) {
    const c = q[h];
    for (let d = 0; d < 4; d++) {
      if (c === head && d === ((s.dir + 2) & 3)) continue;
      const n = step(m, c, d);
      if (n < 0 || dist[n] >= 0 || !passable(sim, s, occ, n, tail)) continue;
      dist[n] = dist[c] + 1; first[n] = c === head ? d : first[c];
      q.push(n); seen++;
    }
  }
  return { dist, first };
}

/** Bir hücreden ulaşılabilen serbest alan (en çok `cap`). */
function space(sim, s, occ, from, tail, cap) {
  const m = sim.map; const seen = new Set([from]); const q = [from];
  for (let h = 0; h < q.length && seen.size < cap; h++) {
    for (let d = 0; d < 4; d++) {
      const n = step(m, q[h], d);
      if (n < 0 || seen.has(n) || !passable(sim, s, occ, n, tail)) continue;
      seen.add(n); q.push(n);
    }
  }
  return seen.size;
}

export function decide(sim, s) {
  const L = LEVELS[s.bot] || LEVELS.normal;
  const m = sim.map; const head = s.body[0];
  if (head === undefined) return null;
  const occ = sim.occupied();
  const tail = s.grow === 0 ? s.body[s.body.length - 1] : -1;
  const rng = sim.rng;
  const dirs = [s.dir, (s.dir + 1) & 3, (s.dir + 3) & 3];

  // hedef: değer / uzaklık en iyi olan yem ya da güç
  const { dist, first } = bfs(sim, s, occ, tail, L.reach);
  let goalDir = -1; let goalVal = 0; let goalDist = 99;
  const consider = (cell, value) => {
    const d = dist[cell];
    if (d <= 0) return;
    const v = value / (d + 2);
    if (v > goalVal) { goalVal = v; goalDir = first[cell]; goalDist = d; }
  };
  for (const f of sim.foods) consider(f.i, f.k === 1 ? 5 : f.k === 2 ? 1.2 : 2);
  for (const it of sim.items) consider(it.i, 3);
  let hunting = false;
  if (L.hunt) {
    for (const o of sim.snakes) {
      if (o === s || !o.alive || o.body.length + 2 >= s.body.length || sim.passes(s, o)) continue;
      const ahead = step(m, step(m, o.body[0], o.dir), o.dir);
      if (ahead >= 0 && dist[ahead] > 0 && dist[ahead] < 8) { const v = 6 / (dist[ahead] + 1); if (v > goalVal) { goalVal = v; goalDir = first[ahead]; goalDist = dist[ahead]; hunting = true; } }
    }
  }

  const cap = Math.min(220, s.body.length * 3 + 24);
  let best = null; let bestScore = -Infinity;
  for (const d of dirs) {
    const c = step(m, head, d);
    let score = 0;
    if (!passable(sim, s, occ, c, tail)) score = -1e6;
    else {
      if (L.space) {
        const room = space(sim, s, occ, c, tail, cap);
        if (room < Math.min(cap, s.body.length + 4)) score -= 5000 - room * 10;
      }
      if (L.risk) {
        for (const o of sim.snakes) {
          if (o === s || !o.alive || sim.passes(s, o) || o.body.length < s.body.length) continue;
          for (let k = 0; k < 4; k++) if (step(m, o.body[0], k) === c) score -= 900;
        }
      }
      if (d === goalDir) score += 400;
      if (d === s.dir) score += 15;
      score += rng.next() * L.noise;
    }
    if (score > bestScore) { bestScore = score; best = d; }
  }
  if (L.mistake && rng.chance(L.mistake)) {
    const safe = dirs.filter((d) => passable(sim, s, occ, step(m, head, d), tail));
    if (safe.length) best = safe[rng.int(safe.length)];
  }
  s.boost = Boolean(sim.cfg.boost && s.bot === 'hard' && s.body.length > 12 && (hunting || goalDist <= 3) && bestScore > 0);
  return best;
}
