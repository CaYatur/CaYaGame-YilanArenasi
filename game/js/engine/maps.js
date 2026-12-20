/*
 * Haritalar. Her harita bir anahtardan yeniden üretilir; ağda yalnız anahtar gider.
 *   c:<seviye>              klasik seviye (1..15)
 *   a:<biçim>:<boy>         arena (biçim: open, pillars, cross, rooms, ring, maze; boy: 0 küçük, 1 orta, 2 büyük)
 *   d:<YYYYMMDD>            günün meydan okuması (tarihten tohumlanır)
 *   e                       sonsuz kip
 * Harita: { key, w, h, walls: Uint8Array, wrap, portals: [[a, b], ...], portalAt: Int32Array, spawn: {i, dir}, exit }
 */
import { Rng, hashString } from './rng.js';

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const DIR_CHARS = 'URDL';
export const opposite = (d) => (d + 2) & 3;

export const ARENA_STYLES = ['open', 'pillars', 'cross', 'rooms', 'ring', 'maze'];
export const ARENA_SIZES = [[40, 26], [50, 32], [60, 38]];
export const CLASSIC_W = 32;
export const CLASSIC_H = 20;

/** Bir hücreden bir yöne adım (sarmalama dahil). Dışarı çıkarsa -1. Kapı (portal) uygulanmaz. */
export function stepRaw(map, i, d) {
  const { w, h } = map;
  let x = (i % w) + DX[d];
  let y = ((i / w) | 0) + DY[d];
  if (map.wrap) { x = (x + w) % w; y = (y + h) % h; } else if (x < 0 || y < 0 || x >= w || y >= h) return -1;
  return y * w + x;
}

/** Adım + kapı: kapı girişine basan baş, eşinin üstüne çıkar. */
export function step(map, i, d) {
  const n = stepRaw(map, i, d);
  if (n < 0) return -1;
  const p = map.portalAt[n];
  return p >= 0 ? p : n;
}

/** İki hücre komşuysa aradaki yön, değilse -1 (sarmalama dahil). */
export function dirBetween(map, a, b) {
  for (let d = 0; d < 4; d++) if (stepRaw(map, a, d) === b) return d;
  return -1;
}

export function blocked(map, i) { return i < 0 || map.walls[i] === 1 || map.portalAt[i] >= 0; }

// ------------------------------------------------------------------ çizim yardımcıları
function blank(key, w, h, { wrap = false, border = !wrap } = {}) {
  const m = { key, w, h, walls: new Uint8Array(w * h), wrap, portals: [], portalAt: new Int32Array(w * h).fill(-1), spawn: null, exit: -1, style: null };
  if (border) rect(m, 0, 0, w, h, true);
  return m;
}
function set(m, x, y, v = 1) { if (x >= 0 && y >= 0 && x < m.w && y < m.h) m.walls[y * m.w + x] = v; }
function fill(m, x, y, w, h, v = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(m, x + i, y + j, v); }
function rect(m, x, y, w, h) { for (let i = 0; i < w; i++) { set(m, x + i, y); set(m, x + i, y + h - 1); } for (let j = 0; j < h; j++) { set(m, x, y + j); set(m, x + w - 1, y + j); } }
function hline(m, x, y, len) { for (let i = 0; i < len; i++) set(m, x + i, y); }
function vline(m, x, y, len) { for (let j = 0; j < len; j++) set(m, x, y + j); }
/** Dört yönlü ayna: sol üst çeyrekte çizilen her şey diğer çeyreklere de geçer. */
function mirror4(m) {
  const { w, h } = m;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m.walls[y * w + x]) continue;
    set(m, w - 1 - x, y); set(m, x, h - 1 - y); set(m, w - 1 - x, h - 1 - y);
  }
}
function portal(m, ax, ay, bx, by) {
  const a = ay * m.w + ax; const b = by * m.w + bx;
  m.walls[a] = 0; m.walls[b] = 0;
  m.portals.push([a, b]);
  // girişe basan, öbür kapının yanındaki hücreye değil, kapının kendisine çıkar; kapılar duvar sayılmaz ama üstünde durulamaz.
  // Basitlik için: girişteki hücre -> eşinin bir yanındaki boş hücre (aşağıda hesaplanır).
}

/** Kapıların çıkış hücrelerini belirler: her kapının boş bir komşusu. */
function finishPortals(m) {
  m.portalAt.fill(-1);
  const exitOf = (cell, from) => {
    // giriş yönü bilinmediği için eş kapının ilk boş komşusu (kapı değil, duvar değil)
    for (let d = 0; d < 4; d++) {
      const n = stepRaw(m, cell, d);
      if (n >= 0 && !m.walls[n] && !m.portals.some(([a, b]) => a === n || b === n) && n !== from) return n;
    }
    return -1;
  };
  for (const [a, b] of m.portals) {
    const ea = exitOf(a, b); const eb = exitOf(b, a);
    if (eb >= 0) m.portalAt[a] = eb;
    if (ea >= 0) m.portalAt[b] = ea;
  }
}

/** Başlangıçtan ulaşılamayan boş hücreleri duvarla doldurur (yem kapalı ceplerde doğmasın). */
export function reachable(m, from) {
  const seen = new Uint8Array(m.w * m.h); const q = [from]; seen[from] = 1; let n = 0;
  while (q.length) {
    const c = q.pop(); n++;
    for (let d = 0; d < 4; d++) {
      let x = stepRaw(m, c, d);
      if (x < 0 || m.walls[x]) continue;
      if (m.portalAt[x] >= 0) x = m.portalAt[x];
      if (!seen[x]) { seen[x] = 1; q.push(x); }
    }
  }
  return { seen, count: n };
}
function sealPockets(m) {
  const { seen } = reachable(m, m.spawn.i);
  for (let i = 0; i < m.walls.length; i++) if (!m.walls[i] && !seen[i] && m.portalAt[i] < 0 && !m.portals.some(([a, b]) => a === i || b === i)) m.walls[i] = 1;
}

/** Önünde en az `need` boş hücre olan, tercih edilen noktaya en yakın başlangıç. */
export function findSpawn(m, px, py, need = 7, preferDir = 1) {
  let best = null; let bestD = Infinity;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const i = y * m.w + x;
    if (blocked(m, i)) continue;
    for (const d of [preferDir, (preferDir + 1) & 3, (preferDir + 3) & 3, opposite(preferDir)]) {
      let ok = true; let c = i;
      // önde `need` hücre, arkada 3 hücre (gövde) boş olmalı
      for (let k = 0; k < need && ok; k++) { c = stepRaw(m, c, d); if (blocked(m, c)) ok = false; }
      c = i;
      for (let k = 0; k < 3 && ok; k++) { c = stepRaw(m, c, opposite(d)); if (blocked(m, c)) ok = false; }
      if (!ok) continue;
      const dist = Math.abs(x - px) + Math.abs(y - py) + (d === preferDir ? 0 : 3);
      if (dist < bestD) { bestD = dist; best = { i, dir: d }; }
      break;
    }
  }
  return best;
}

/** Başlangıçtan en uzak, etrafı açık hücre: klasik kipte çıkış kapısı. */
function farthest(m, from) {
  const dist = new Int32Array(m.w * m.h).fill(-1); const q = [from]; dist[from] = 0; let best = from;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    for (let d = 0; d < 4; d++) {
      let x = stepRaw(m, c, d);
      if (x < 0 || m.walls[x]) continue;
      if (m.portalAt[x] >= 0) x = m.portalAt[x];
      if (dist[x] < 0) {
        dist[x] = dist[c] + 1; q.push(x);
        let open = 0; for (let e = 0; e < 4; e++) { const y = stepRaw(m, x, e); if (y >= 0 && !blocked(m, y)) open++; }
        if (open >= 3 && dist[x] >= dist[best]) best = x;
      }
    }
  }
  return best;
}

// ------------------------------------------------------------------ klasik seviyeler
const W = CLASSIC_W; const H = CLASSIC_H;
/** Her seviye: çizim + kurallar. speed: hücre/sn, goal: çıkış için yem. */
export const LEVELS = [
  { id: 1, speed: 7, goal: 8, draw() {} },
  { id: 2, speed: 7.5, goal: 9, draw(m) { fill(m, 7, 5, 3, 3); mirror4(m); } },
  { id: 3, speed: 8, goal: 10, draw(m) { hline(m, 5, 6, 10); hline(m, 17, 13, 10); vline(m, 15, 1, 3); vline(m, 16, 16, 3); } },
  { id: 4, speed: 8, goal: 10, wrap: true, draw(m) { hline(m, 9, 9, 6); vline(m, 15, 4, 5); mirror4(m); } },
  { id: 5, speed: 8.5, goal: 11, draw(m) { for (let x = 5; x < 16; x += 5) for (let y = 4; y < 10; y += 4) fill(m, x, y, 2, 2); mirror4(m); } },
  { id: 6, speed: 8.5, goal: 11, draw(m) { vline(m, 15, 1, 6); hline(m, 1, 9, 6); hline(m, 10, 9, 5); vline(m, 15, 10, 0); mirror4(m); } },
  { id: 7, speed: 9, goal: 12, portals: [[4, 4, 27, 15], [27, 4, 4, 15]], draw(m) { vline(m, 10, 3, 7); vline(m, 21, 10, 7); } },
  { id: 8, speed: 9, goal: 12, draw(m) { for (let k = 0; k < 6; k++) { set(m, 15 - k, 4 + k); set(m, 10 - k + 5, 4 + k); } set(m, 9, 9); hline(m, 3, 9, 3); mirror4(m); } },
  { id: 9, speed: 9.5, goal: 13, draw(m) { for (let k = 0; k < 4; k++) { const x = 4 + k * 7; if (k % 2) vline(m, x, 1, 13); else vline(m, x, 6, 13); } } },
  { id: 10, speed: 9.5, goal: 13, wrap: true, draw(m) { rect(m, 4, 3, 24, 14); for (const [x, y] of [[15, 3], [16, 3], [15, 16], [16, 16], [4, 9], [4, 10], [27, 9], [27, 10]]) set(m, x, y, 0); fill(m, 13, 8, 6, 4); } },
  { id: 11, speed: 10, goal: 14, draw(m) { rect(m, 5, 4, 22, 12); rect(m, 10, 7, 12, 6); for (const [x, y] of [[15, 4], [16, 4], [26, 9], [26, 10], [10, 9], [10, 10], [21, 9], [21, 10], [15, 15], [16, 15], [5, 9], [5, 10]]) set(m, x, y, 0); } },
  { id: 12, speed: 10, goal: 14, draw(m) { for (let y = 3; y < H - 2; y += 3) for (let x = 3 + (y % 2) * 2; x < W - 2; x += 4) set(m, x, y); } },
  { id: 13, speed: 10.5, goal: 15, portals: [[2, 2, 29, 17]], draw(m) { rect(m, 9, 5, 14, 10); for (const [x, y] of [[15, 5], [16, 5], [15, 14], [16, 14]]) set(m, x, y, 0); fill(m, 3, 9, 4, 2); fill(m, 25, 9, 4, 2); } },
  { id: 14, speed: 11, goal: 15, wrap: true, portals: [[8, 10, 23, 10]], draw(m) { vline(m, 4, 2, 6); vline(m, 4, 12, 6); vline(m, 27, 2, 6); vline(m, 27, 12, 6); hline(m, 11, 4, 10); hline(m, 11, 15, 10); } },
  { id: 15, speed: 11.5, goal: 16, portals: [[3, 3, 28, 16]], draw(m) { for (let k = 0; k < 3; k++) { hline(m, 6 + k * 3, 4 + k * 2, 4); } fill(m, 14, 9, 4, 2); vline(m, 8, 11, 6); hline(m, 20, 14, 7); mirror4(m); for (const [x, y] of [[3, 3], [28, 16], [28, 3], [3, 16]]) set(m, x, y, 0); } },
];

function buildClassic(n) {
  const L = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, n - 1))];
  const m = blank('c:' + L.id, W, H, { wrap: Boolean(L.wrap) });
  L.draw(m);
  for (const p of L.portals || []) portal(m, ...p);
  finishPortals(m);
  m.spawn = findSpawn(m, 6, H >> 1, 8, 1);
  sealPockets(m);
  m.exit = farthest(m, m.spawn.i);
  m.level = L;
  return m;
}

// ------------------------------------------------------------------ arena
function buildArena(style, size) {
  const [w, h] = ARENA_SIZES[Math.max(0, Math.min(2, size | 0))];
  const m = blank(`a:${style}:${size | 0}`, w, h);
  const cx = w >> 1; const cy = h >> 1;
  switch (style) {
    case 'pillars':
      for (let y = 5; y < cy - 1; y += 6) for (let x = 5; x < cx - 1; x += 7) fill(m, x, y, 2, 2);
      mirror4(m); break;
    case 'cross':
      hline(m, cx - 7, cy - 1, 5); vline(m, cx - 1, cy - 7, 5); hline(m, 4, 4, 6); vline(m, 4, 4, 5);
      mirror4(m); break;
    case 'rooms': {
      vline(m, cx - 1, 1, cy - 4); hline(m, 1, cy - 1, cx - 8); hline(m, cx - 4, cy - 1, 2);
      mirror4(m); break;
    }
    case 'ring':
      rect(m, 8, 6, w - 16, h - 12);
      for (const [x, y] of [[cx - 1, 6], [cx, 6], [cx - 1, h - 7], [cx, h - 7], [8, cy - 1], [8, cy], [w - 9, cy - 1], [w - 9, cy]]) set(m, x, y, 0);
      fill(m, cx - 2, cy - 2, 4, 4); break;
    case 'maze':
      for (let y = 5; y < cy; y += 5) hline(m, 4 + (y % 2) * 3, y, cx - 9);
      for (let x = 8; x < cx; x += 8) vline(m, x, 3, 3);
      mirror4(m); break;
    default: break;
  }
  finishPortals(m);
  m.spawn = findSpawn(m, cx, cy, 6, 1);
  sealPockets(m);
  m.style = style;
  return m;
}

// ------------------------------------------------------------------ sonsuz ve günlük
function buildEndless() {
  const m = blank('e', 34, 22, { wrap: true });
  finishPortals(m);
  m.spawn = findSpawn(m, 8, 11, 8, 1);
  return m;
}

/** Günün meydan okumasının kuralları ve haritası tarihten çıkar; herkes aynı günü oynar. */
export function dailyRules(dateKey) {
  const r = new Rng(hashString('yilan-gunluk:' + dateKey));
  const wrap = r.chance(0.4);
  const twists = ['gold-rush', 'speedy', 'powers', 'portals', 'tight'];
  const twist = twists[r.int(twists.length)];
  return { seed: r.int(2 ** 31), wrap, twist, speed: twist === 'speedy' ? 11 : 8.5 + r.int(3) * 0.5, duration: 120 };
}

function buildDaily(dateKey) {
  const rules = dailyRules(dateKey);
  // Engeller rastgele; kapalı cep çok alan yerse (boş alan %65'in altı) aynı tarihten sıradaki deneme kurulur.
  for (let attempt = 0; ; attempt++) {
    const m = dailyAttempt(dateKey, rules, new Rng(rules.seed + attempt * 7919), attempt >= 8);
    const free = m.walls.reduce((a, v) => a + (v ? 0 : 1), 0);
    if (free / (m.w * m.h) >= 0.65 || attempt >= 8) { m.rules = rules; return m; }
  }
}

function dailyAttempt(dateKey, rules, r, plain) {
  const w = rules.twist === 'tight' ? 28 : 36; const h = rules.twist === 'tight' ? 18 : 24;
  const m = blank('d:' + dateKey, w, h, { wrap: rules.wrap });
  const qx = w >> 1; const qy = h >> 1;
  const blocks = plain ? 0 : 3 + r.int(4);
  for (let k = 0; k < blocks; k++) {
    const bw = 1 + r.int(4); const bh = 1 + r.int(3);
    const x = 2 + r.int(qx - bw - 2); const y = 2 + r.int(qy - bh - 2);
    if (r.chance(0.5)) fill(m, x, y, bw, bh); else if (r.chance(0.5)) hline(m, x, y, bw + 2); else vline(m, x, y, bh + 2);
  }
  mirror4(m);
  // ortada başlangıç için bir koridor aç
  for (let x = 2; x < w - 2; x++) set(m, x, qy, 0);
  if (rules.twist === 'portals') portal(m, 2, 2, w - 3, h - 3);
  finishPortals(m);
  m.spawn = findSpawn(m, 5, qy, 8, 1);
  sealPockets(m);
  return m;
}

const cache = new Map();
export function buildMap(key) {
  if (cache.has(key)) return cache.get(key);
  const [kind, a, b] = String(key).split(':');
  let m;
  if (kind === 'c') m = buildClassic(parseInt(a, 10) || 1);
  else if (kind === 'a') m = buildArena(ARENA_STYLES.includes(a) ? a : 'open', parseInt(b, 10) || 0);
  else if (kind === 'd') m = buildDaily(/^\d{8}$/.test(a) ? a : '20260101');
  else m = buildEndless();
  if (cache.size > 64) cache.clear();
  cache.set(key, m);
  return m;
}

export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** Oyuncu sayısına göre arena boyu. */
export function arenaSizeFor(n) { return n <= 3 ? 0 : n <= 6 ? 1 : 2; }
