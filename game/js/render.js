/*
 * Tuval (canvas) çizimi: arka plan ve duvar katmanı önbellekte, yılanlar aradeğerlemeli,
 * yemler ve güçler canlı, parçacıklar, kamera takibi ve küçük harita.
 * prefers-reduced-motion ya da "az efekt" ayarında sarsıntı, sallanma ve parçacıkların çoğu kapanır.
 */
import { skinById, TEAM_COLORS } from './skins.js';
import { dirBetween, DX, DY } from './engine/maps.js';
import { POWERS, TICK_RATE } from './engine/sim.js';

export const POWER_COLORS = { speed: '#facc15', shield: '#38bdf8', ghost: '#e2e8f0', magnet: '#f472b6', double: '#a3e635' };
/** Zemin ve taş renkleri: göz yormayan koyu çim, açık gri-yeşil duvar. */
const FLOOR = '#1c3427'; const FLOOR2 = '#213c2d'; const WALL = '#8a9f92'; const WALL_SIDE = '#566a5e';
const FOOD_HUES = [150, 190, 280, 330, 30, 60];

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) { const A = hexToRgb(a); const B = hexToRgb(b); return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`; }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Kostüm deseninde gövdenin t. halkasının rengi (t: baştan uzaklık, n: uzunluk). */
export function segmentColor(skin, t, n, time, team = null) {
  const a = team ? team.a : skin.a; const b = team ? team.b : skin.b;
  const u = n > 1 ? t / (n - 1) : 0;
  switch (skin.pattern) {
    case 'stripes': return Math.floor(t / 1.2) % 2 === 0 ? a : mix(b, a, 0.15);
    case 'bands': return Math.floor(t / 3) % 2 === 0 ? a : b;
    case 'rainbow': return `hsl(${(t * 16 + time * 0.08) % 360},85%,62%)`;
    case 'stars': return mix(b, a, 0.15 + 0.1 * Math.sin(t * 0.7));
    case 'scales': return mix(a, b, u * 0.8 + (Math.floor(t) % 2) * 0.12);
    default: return mix(a, b, u);
  }
}

export class Renderer {
  constructor(canvas, { reduced = false, fx = 'high' } = {}) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.reduced = reduced; this.fx = fx; this.grid = true;
    this.particles = []; this.texts = [];
    this.layerKey = ''; this.layer = null;
    this.cam = { x: 0, y: 0, ready: false };
    this.shake = 0; this.flash = 0;
    this.follow = null; this.myIds = [];
    this.scene = ''; this.inset = { top: 0, right: 0, bottom: 0, left: 0 }; this.mapShift = [0, 0];
    this.dpr = 1; this.cw = 0; this.ch = 0;
    this.last = 0;
  }

  get lowFx() { return this.reduced || this.fx === 'low'; }

  resize() {
    const r = this.c.getBoundingClientRect ? this.c.getBoundingClientRect() : { width: this.c.width, height: this.c.height };
    this.dpr = Math.min(2, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1);
    const w = Math.max(1, Math.round(r.width * this.dpr)); const h = Math.max(1, Math.round(r.height * this.dpr));
    if (w !== this.c.width || h !== this.c.height) { this.c.width = w; this.c.height = h; this.layerKey = ''; }
    this.cw = w; this.ch = h;
  }

  /** Kamera: harita sığarsa tamamı, sığmazsa takip edilen başa odaklanır. */
  layout(map) {
    const q = this.inset; const d = this.dpr;
    const a = this.area = { x: q.left * d, y: q.top * d, w: Math.max(40, this.cw - (q.left + q.right) * d), h: Math.max(40, this.ch - (q.top + q.bottom) * d) };
    const pad = 8 * d;
    const fit = Math.min((a.w - pad * 2) / map.w, (a.h - pad * 2) / map.h);
    const minCell = 13 * d;
    if (this.scene) {
      // Menü sahnesi: 'follow' yakından izler, 'cover' haritayla bütün alanı doldurur
      this.followCam = true;
      this.cell = this.scene === 'cover' ? Math.ceil(Math.max(a.w / map.w, a.h / map.h)) : Math.round(clamp(Math.min(a.w, a.h) / 18, 17 * d, 40 * d));
    } else {
      this.followCam = fit < minCell && map.key.startsWith('a:');
      this.cell = this.followCam ? Math.max(minCell, Math.min(this.cw, this.ch) / 24) : Math.max(4, Math.floor(fit));
    }
    this.worldW = map.w * this.cell; this.worldH = map.h * this.cell;
  }

  center(map, i) { const s = this.cell; return [((i % map.w) + 0.5) * s, (((i / map.w) | 0) + 0.5) * s]; }

  // ------------------------------------------------------------ önbellek katman (arka plan + duvarlar)
  buildLayer(map) {
    const key = `${map.key}:${this.cell}:${this.grid}`;
    if (key === this.layerKey && this.layer) return;
    this.layerKey = key;
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(this.worldW, this.worldH) : Object.assign(document.createElement('canvas'), { width: this.worldW, height: this.worldH });
    const g = cv.getContext('2d'); const s = this.cell;
    g.fillStyle = FLOOR; g.fillRect(0, 0, this.worldW, this.worldH);
    // dama dokusu
    g.fillStyle = FLOOR2;
    for (let y = 0; y < map.h; y++) for (let x = (y % 2); x < map.w; x += 2) g.fillRect(x * s, y * s, s, s);
    if (this.grid) {
      g.fillStyle = 'rgba(255,255,255,0.09)';
      const r = Math.max(1, s * 0.05);
      for (let y = 1; y < map.h; y++) for (let x = 1; x < map.w; x++) { g.beginPath(); g.arc(x * s, y * s, r, 0, Math.PI * 2); g.fill(); }
    }
    if (map.wrap) {
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.setLineDash([s * 0.4, s * 0.4]); g.lineWidth = Math.max(1, s * 0.08);
      g.strokeRect(1, 1, this.worldW - 2, this.worldH - 2); g.setLineDash([]);
    }
    // duvarlar: tek parça düz taş; alttan ince gölge, üstten açık kenar
    const wall = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h && map.walls[y * map.w + x];
    const lip = Math.max(2, Math.round(s * 0.2));
    g.fillStyle = 'rgba(0,0,0,0.32)';
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (wall(x, y) && !wall(x, y + 1)) g.fillRect(x * s, (y + 1) * s, s, lip);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      if (!wall(x, y)) continue;
      g.fillStyle = WALL; g.fillRect(x * s, y * s, s, s);
      if (!wall(x, y + 1)) { g.fillStyle = WALL_SIDE; g.fillRect(x * s, (y + 1) * s - lip, s, lip); }
    }
    this.layer = cv;
  }

  // ------------------------------------------------------------ çizim
  draw(sim, alpha, now, { myIds = [], follow = null, hud = null } = {}) {
    const ctx = this.ctx; const map = sim.map;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016; this.last = now;
    this.layout(map); this.buildLayer(map);
    const s = this.cell;
    // kamera
    let ox; let oy;
    const followSnake = follow && sim.snake(follow);
    if (this.followCam) {
      let fx = this.worldW / 2; let fy = this.worldH / 2;
      if (followSnake && followSnake.body.length) [fx, fy] = this.headPos(sim, followSnake, alpha);
      const a = this.area; const lim = (v, off, len, world) => (world <= len ? (world - len) / 2 - off : clamp(v - off - len / 2, -off, world - off - len));
      const tx = lim(fx, a.x, a.w, this.worldW);
      const ty = lim(fy, a.y, a.h, this.worldH);
      if (!this.cam.ready) { this.cam.x = tx; this.cam.y = ty; this.cam.ready = true; }
      const k = this.reduced ? 1 : 1 - Math.pow(this.scene ? 0.2 : 0.0015, dt);
      this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
      ox = -this.cam.x; oy = -this.cam.y;
    } else {
      ox = Math.floor(this.area.x + (this.area.w - this.worldW) / 2); oy = Math.floor(this.area.y + (this.area.h - this.worldH) / 2);
      this.cam.ready = false;
    }
    if (this.shake > 0 && !this.lowFx) { ox += (Math.random() - 0.5) * this.shake * s; oy += (Math.random() - 0.5) * this.shake * s; this.shake = Math.max(0, this.shake - dt * 3); } else this.shake = 0;
    this.ox = ox; this.oy = oy;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0b0d'; ctx.fillRect(0, 0, this.cw, this.ch);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.drawImage(this.layer, 0, 0);
    if (!map.wrap) { ctx.strokeStyle = WALL; ctx.lineWidth = Math.max(2, s * 0.16); ctx.strokeRect(0, 0, this.worldW, this.worldH); }

    this.drawPortals(sim, now);
    this.drawExit(sim, now);
    this.drawFoods(sim, now);
    this.drawItems(sim, now);
    const order = sim.snakes.filter((x) => x.alive).sort((a, b) => (myIds.includes(a.id) ? 1 : 0) - (myIds.includes(b.id) ? 1 : 0));
    for (const sn of order) this.drawSnake(sim, sn, alpha, now, myIds.includes(sn.id));
    this.stepParticles(ctx, dt);
    if (sim.cfg.mode === 'arena' && !this.scene) for (const sn of order) this.drawName(sim, sn, alpha, myIds.includes(sn.id));
    ctx.restore();
    if (this.flash > 0) { ctx.fillStyle = `rgba(248,113,113,${this.flash * 0.25})`; ctx.fillRect(0, 0, this.cw, this.ch); this.flash = Math.max(0, this.flash - dt * 2); }
    if (this.followCam && !this.scene) this.drawMinimap(sim, myIds);
  }

  progress(sim, sn, alpha) {
    const perTick = sim.speedOf(sn) / TICK_RATE;
    return clamp(sn.acc + perTick * alpha, 0, 1);
  }

  headPos(sim, sn, alpha) {
    const map = sim.map; const f = this.progress(sim, sn, alpha);
    const [hx, hy] = this.center(map, sn.body[0]);
    if (sn.body.length < 2 || dirBetween(map, sn.body[1], sn.body[0]) < 0) return [hx, hy];
    const [px, py] = this.center(map, sn.body[1]);
    if (Math.abs(hx - px) > this.cell * 1.5 || Math.abs(hy - py) > this.cell * 1.5) return [hx, hy];
    return [px + (hx - px) * f, py + (hy - py) * f];
  }

  /** Gövde noktaları (piksel), kopukluklarda (sarmalama, kapı) ayrı parçalar. */
  pieces(sim, sn, alpha) {
    const map = sim.map; const s = this.cell; const f = this.progress(sim, sn, alpha);
    const pts = [this.headPos(sim, sn, alpha)];
    for (let k = 1; k < sn.body.length; k++) pts.push(this.center(map, sn.body[k]));
    if (sn.lastTail >= 0 && sn.body.length && dirBetween(map, sn.body[sn.body.length - 1], sn.lastTail) >= 0) {
      const [tx, ty] = this.center(map, sn.lastTail); const [lx, ly] = pts[pts.length - 1];
      if (Math.abs(tx - lx) <= s * 1.5 && Math.abs(ty - ly) <= s * 1.5) pts.push([tx + (lx - tx) * f, ty + (ly - ty) * f]);
    }
    const out = []; let cur = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1]; const [bx, by] = pts[k];
      if (Math.abs(ax - bx) > s * 1.5 || Math.abs(ay - by) > s * 1.5) { out.push(cur); cur = []; }
      cur.push(pts[k]);
    }
    out.push(cur);
    return out;
  }

  drawSnake(sim, sn, alpha, now, mine) {
    const ctx = this.ctx; const s = this.cell;
    const skin = skinById(sn.skin);
    const team = sim.cfg.teams ? TEAM_COLORS[sn.team & 1] : null;
    const parts = this.pieces(sim, sn, alpha);
    const n = sn.body.length;
    ctx.save();
    let a = 1;
    if (sn.pw.ghost > 0) a = 0.45;
    if (sn.inv > 0) a = Math.min(a, 0.4 + 0.35 * Math.sin(now / 70));
    ctx.globalAlpha = a;
    // gölge / dış hat
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = s * 0.92;
    for (const p of parts) { if (p.length < 2) continue; ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1] + s * 0.08); for (const [x, y] of p) ctx.lineTo(x, y + s * 0.08); ctx.stroke(); }
    // ışıltılı kostüm: düz, açık renkli bir dış çizgi
    if (skin.pattern === 'glow') { ctx.strokeStyle = mix((team || skin).a, '#ffffff', 0.55); ctx.lineWidth = s * 0.98; for (const p of parts) { if (p.length < 2) continue; ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (const [x, y] of p) ctx.lineTo(x, y); ctx.stroke(); } }
    // gövde: baştan kuyruğa incelen kısa parçalar (kuyruktan başa çizilir, baş üstte kalır)
    const step = 0.4;
    const flat = [];
    let dist = 0;
    for (const p of parts) for (let k = 0; k < p.length; k++) {
      if (k === 0) { flat.push([p[0][0], p[0][1], dist, true]); continue; }
      const [ax, ay] = p[k - 1]; const [bx, by] = p[k];
      const len = Math.hypot(bx - ax, by - ay) / s;
      const m = Math.max(1, Math.ceil(len / step));
      for (let j = 1; j <= m; j++) flat.push([ax + (bx - ax) * j / m, ay + (by - ay) * j / m, dist + len * j / m]);
      dist += len;
    }
    for (let k = flat.length - 1; k >= 0; k--) {
      const [x, y, t] = flat[k];
      const taper = 1 - clamp(t / Math.max(6, n), 0, 1) * 0.42;
      const e = flat[k + 1] && !flat[k + 1][3] ? flat[k + 1] : flat[k];
      ctx.strokeStyle = segmentColor(skin, t, Math.max(n, 2), now, team); ctx.lineWidth = s * 0.84 * taper;
      ctx.beginPath(); ctx.moveTo(e[0], e[1]); ctx.lineTo(x + 0.01, y); ctx.stroke();
    }
    // desen ayrıntıları
    if (!this.lowFx) {
      if (skin.pattern === 'dots' || skin.pattern === 'stars') {
        for (let k = 0; k < flat.length; k++) {
          const [x, y, t] = flat[k];
          if (Math.abs(t % 1.5) > step * 0.55 || t < 1) continue;
          const tw = skin.pattern === 'stars' ? 0.5 + 0.5 * Math.sin(now / 300 + t * 3) : 1;
          ctx.fillStyle = skin.pattern === 'stars' ? `rgba(255,255,255,${0.35 + 0.6 * tw})` : mix(team ? team.b : skin.b, '#ffffff', 0.25);
          ctx.beginPath(); ctx.arc(x, y, s * (skin.pattern === 'stars' ? 0.07 : 0.11), 0, Math.PI * 2); ctx.fill();
        }
      }
      // sırt parıltısı
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = s * 0.12;
      for (const p of parts) { if (p.length < 2) continue; ctx.beginPath(); ctx.moveTo(p[0][0] - s * 0.1, p[0][1] - s * 0.12); for (const [x, y] of p) ctx.lineTo(x - s * 0.1, y - s * 0.12); ctx.stroke(); }
    }
    // baş
    const [hx, hy] = parts[0][0];
    const d = sn.dir; const dx = DX[d]; const dy = DY[d];
    ctx.fillStyle = segmentColor(skin, 0, Math.max(n, 2), now, team);
    ctx.beginPath(); ctx.ellipse(hx + dx * s * 0.06, hy + dy * s * 0.06, s * 0.5, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    // dil: ara sıra
    const phase = (now / 1000 + sn.id.length * 0.37) % 2.6;
    if (phase < 0.18 && !this.reduced) {
      ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = Math.max(1, s * 0.07);
      const bx = hx + dx * s * 0.5; const by = hy + dy * s * 0.5; const ex = bx + dx * s * 0.35; const ey = by + dy * s * 0.35;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.lineTo(ex + (dx - dy) * s * 0.12, ey + (dy + dx) * s * 0.12); ctx.moveTo(ex, ey); ctx.lineTo(ex + (dx + dy) * s * 0.12, ey + (dy - dx) * s * 0.12); ctx.stroke();
    }
    // gözler
    const px = -dy; const py = dx;
    for (const side of [-1, 1]) {
      const ex = hx + dx * s * 0.14 + px * side * s * 0.22; const ey = hy + dy * s * 0.14 + py * side * s * 0.22;
      ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(ex, ey, s * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(ex + dx * s * 0.05, ey + dy * s * 0.05, s * 0.075, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (sn.pw.shield > 0) {
      ctx.strokeStyle = `rgba(56,189,248,${0.55 + 0.25 * Math.sin(now / 160)})`; ctx.lineWidth = Math.max(1.5, s * 0.08);
      ctx.beginPath(); ctx.arc(hx, hy, s * 0.82, 0, Math.PI * 2); ctx.stroke();
    }
    if (sn.pw.magnet > 0 && !this.lowFx) {
      ctx.strokeStyle = 'rgba(244,114,182,0.22)'; ctx.lineWidth = 1;
      const r = (now / 8) % (s * 3);
      ctx.beginPath(); ctx.arc(hx, hy, s * 3 - r, 0, Math.PI * 2); ctx.stroke();
    }
    if (mine && sim.cfg.mode === 'arena') {
      ctx.fillStyle = '#f8fafc';
      const by = hy - s * 1.45 + (this.reduced ? 0 : Math.sin(now / 200) * s * 0.08);
      ctx.beginPath(); ctx.moveTo(hx - s * 0.22, by); ctx.lineTo(hx + s * 0.22, by); ctx.lineTo(hx, by + s * 0.26); ctx.closePath(); ctx.fill();
    }
    if (sn.boost && sim.boosting(sn) && !this.lowFx && Math.random() < 0.7) {
      const tail = parts[parts.length - 1]; const [tx, ty] = tail[tail.length - 1];
      this.particles.push({ x: tx, y: ty, vx: (Math.random() - 0.5) * s, vy: (Math.random() - 0.5) * s, life: 0.4, max: 0.4, r: s * 0.16, c: skin.a });
    }
    ctx.restore();
  }

  drawName(sim, sn, alpha, mine) {
    if (!sn.name) return;
    const ctx = this.ctx; const s = this.cell;
    const [hx, hy] = this.headPos(sim, sn, alpha);
    const fs = Math.max(10 * this.dpr, s * 0.5);
    ctx.font = `600 ${fs}px Geist, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = sn.name + (sn.bot ? '' : '');
    const w = ctx.measureText(label).width + fs * 0.8;
    const y = hy - s * (mine ? 1.95 : 1.15);
    ctx.fillStyle = 'rgba(11,11,13,0.72)'; roundRect(ctx, hx - w / 2, y - fs * 0.7, w, fs * 1.4, 3 * this.dpr); ctx.fill();
    ctx.fillStyle = sim.cfg.teams ? TEAM_COLORS[sn.team & 1].a : mine ? '#f8fafc' : '#cbd5e1';
    ctx.fillText(label, hx, y + 1);
  }

  drawFoods(sim, now) {
    const ctx = this.ctx; const map = sim.map; const s = this.cell;
    for (const f of sim.foods) {
      const [x, y] = this.center(map, f.i);
      const pulse = this.reduced ? 1 : 1 + 0.08 * Math.sin(now / 220 + f.i);
      if (f.k === 1) {
        const left = f.x ? (f.x - sim.tick) / TICK_RATE : 9;
        if (left < 2.5 && Math.floor(now / 120) % 2) continue;
        this.star(x, y, s * 0.42 * pulse, now / 600, '#fde047', '#f59e0b');
        if (!this.lowFx && Math.random() < 0.06) this.particles.push({ x: x + (Math.random() - 0.5) * s, y: y + (Math.random() - 0.5) * s, vx: 0, vy: -s * 0.4, life: 0.6, max: 0.6, r: s * 0.06, c: '#fef9c3' });
      } else if (f.k === 2) {
        ctx.fillStyle = 'rgba(253,230,138,0.85)';
        ctx.beginPath(); ctx.arc(x, y, s * 0.16 * pulse, 0, Math.PI * 2); ctx.fill();
      } else {
        const hue = FOOD_HUES[f.i % FOOD_HUES.length];
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.arc(x, y + s * 0.08, s * 0.32, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `hsl(${hue},82%,64%)`; ctx.beginPath(); ctx.arc(x, y, s * 0.3 * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(x - s * 0.09, y - s * 0.1, s * 0.07, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  star(x, y, r, rot, c1, c2) {
    const ctx = this.ctx;
    ctx.fillStyle = c1; ctx.strokeStyle = c2; ctx.lineWidth = Math.max(1, r * 0.16); ctx.lineJoin = 'round'; ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = rot + k * Math.PI / 5 - Math.PI / 2; const rr = k % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  drawItems(sim, now) {
    const map = sim.map; const s = this.cell;
    for (const it of sim.items) {
      const [x, y0] = this.center(map, it.i);
      const y = y0 + (this.reduced ? 0 : Math.sin(now / 260 + it.i) * s * 0.08);
      const left = (it.x - sim.tick) / TICK_RATE;
      if (left < 3 && Math.floor(now / 140) % 2) continue;
      drawPowerIcon(this.ctx, POWERS[it.k], x, y, s * 0.96);
    }
  }

  drawPortals(sim, now) {
    const ctx = this.ctx; const map = sim.map; const s = this.cell;
    map.portals.forEach(([a, b], n) => {
      const hue = n ? 300 : 190;
      for (const c of [a, b]) {
        const [x, y] = this.center(map, c);
        for (let k = 0; k < 3; k++) {
          ctx.strokeStyle = `hsla(${hue},90%,${60 + k * 8}%,${0.8 - k * 0.2})`; ctx.lineWidth = Math.max(1, s * 0.09);
          const r = s * (0.42 - k * 0.11); const st = (this.reduced ? 0 : now / (300 + k * 120)) * (k % 2 ? -1 : 1);
          ctx.beginPath(); ctx.arc(x, y, r, st, st + Math.PI * 1.4); ctx.stroke();
        }
      }
    });
  }

  drawExit(sim, now) {
    const map = sim.map;
    if (map.exit < 0 || sim.cfg.mode !== 'classic') return;
    const ctx = this.ctx; const s = this.cell; const [x, y] = this.center(map, map.exit);
    if (!sim.exitOpen) {
      ctx.strokeStyle = 'rgba(148,163,184,0.25)'; ctx.lineWidth = Math.max(1, s * 0.06); ctx.setLineDash([s * 0.12, s * 0.12]);
      roundRect(ctx, x - s * 0.42, y - s * 0.42, s * 0.84, s * 0.84, s * 0.2); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    const p = this.reduced ? 0.5 : (Math.sin(now / 180) + 1) / 2;
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + p * 0.5})`; ctx.lineWidth = Math.max(2, s * 0.1);
    roundRect(ctx, x - s * (0.55 + p * 0.12), y - s * (0.55 + p * 0.12), s * (1.1 + p * 0.24), s * (1.1 + p * 0.24), s * 0.22); ctx.stroke();
    ctx.fillStyle = '#ecfdf5'; roundRect(ctx, x - s * 0.36, y - s * 0.36, s * 0.72, s * 0.72, s * 0.18); ctx.fill();
    ctx.fillStyle = '#059669';
    ctx.beginPath(); ctx.moveTo(x - s * 0.14, y - s * 0.2); ctx.lineTo(x + s * 0.18, y); ctx.lineTo(x - s * 0.14, y + s * 0.2); ctx.closePath(); ctx.fill();
  }

  drawMinimap(sim, myIds) {
    const ctx = this.ctx; const map = sim.map;
    const mw = Math.min(170 * this.dpr, this.cw * 0.3); const k = mw / map.w; const mh = map.h * k;
    const x0 = this.cw - mw - (10 + this.mapShift[0]) * this.dpr; const y0 = this.ch - mh - (10 + this.mapShift[1]) * this.dpr;
    ctx.fillStyle = 'rgba(11,11,13,0.84)'; roundRect(ctx, x0 - 4, y0 - 4, mw + 8, mh + 8, 4 * this.dpr); ctx.fill();
    ctx.fillStyle = 'rgba(100,116,139,0.6)';
    for (let i = 0; i < map.walls.length; i++) if (map.walls[i]) ctx.fillRect(x0 + (i % map.w) * k, y0 + ((i / map.w) | 0) * k, Math.ceil(k), Math.ceil(k));
    for (const sn of sim.snakes) {
      if (!sn.alive) continue;
      const skin = skinById(sn.skin); const team = sim.cfg.teams ? TEAM_COLORS[sn.team & 1] : null;
      ctx.fillStyle = myIds.includes(sn.id) ? '#ffffff' : (team || skin).a;
      const i = sn.body[0]; const r = myIds.includes(sn.id) ? 3 : 2;
      ctx.fillRect(x0 + (i % map.w) * k - r, y0 + ((i / map.w) | 0) * k - r, r * 2, r * 2);
    }
    ctx.strokeStyle = 'rgba(248,250,252,0.5)'; ctx.lineWidth = 1;
    const vx = Math.max(0, -this.ox / this.cell); const vy = Math.max(0, -this.oy / this.cell);
    ctx.strokeRect(x0 + vx * k, y0 + vy * k, (Math.min(map.w, (this.cw - this.ox) / this.cell) - vx) * k, (Math.min(map.h, (this.ch - this.oy) / this.cell) - vy) * k);
  }

  // ------------------------------------------------------------ olaylar ve parçacıklar
  onEvents(sim, events, myIds = []) {
    const map = sim.map; const s = this.cell || 16;
    const many = this.lowFx ? 0.3 : 1;
    for (const e of events) {
      if (e.e === 'eat') {
        const [x, y] = this.center(map, e.at);
        const c = e.k === 1 ? '#fde047' : e.k === 2 ? '#fde68a' : `hsl(${FOOD_HUES[e.at % FOOD_HUES.length]},90%,65%)`;
        this.burst(x, y, c, Math.round((e.k === 1 ? 18 : 8) * many), s * 2.2);
        if (myIds.includes(e.id) && e.k !== 2) this.text(x, y, e.k === 1 ? '+50' : '+10', c);
      } else if (e.e === 'die') {
        const sn = sim.snake(e.id); const skin = skinById(sn ? sn.skin : 'mint');
        (e.body || []).forEach((c, n) => { if (n % (this.lowFx ? 4 : 1)) return; const [x, y] = this.center(map, c); this.burst(x, y, n % 2 ? skin.a : skin.b, 3, s * 2.5); });
        if (myIds.includes(e.id)) { this.shake = 0.6; this.flash = 1; }
      } else if (e.e === 'kill' && myIds.includes(e.id)) {
        const sn = sim.snake(e.id); if (sn && sn.body.length) { const [x, y] = this.center(map, sn.body[0]); this.text(x, y - s, '+100', '#f87171'); }
        this.shake = Math.max(this.shake, 0.25);
      } else if (e.e === 'power') {
        const [x, y] = this.center(map, e.at); this.ring(x, y, POWER_COLORS[e.k]); this.burst(x, y, POWER_COLORS[e.k], Math.round(14 * many), s * 3);
      } else if (e.e === 'spawn' && sim.cfg.mode === 'arena') {
        const [x, y] = this.center(map, e.at); this.ring(x, y, '#e2e8f0');
      } else if (e.e === 'exit') {
        const [x, y] = this.center(map, e.at); this.ring(x, y, '#34d399'); this.burst(x, y, '#34d399', Math.round(24 * many), s * 3);
      } else if (e.e === 'shield') {
        const sn = sim.snake(e.id); if (sn && sn.body.length) { const [x, y] = this.center(map, sn.body[0]); this.ring(x, y, '#38bdf8'); }
      }
    }
  }

  burst(x, y, c, n, speed) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2; const v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, max: 0.9, r: this.cell * (0.06 + Math.random() * 0.1), c });
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }
  ring(x, y, c) { this.particles.push({ x, y, ring: true, life: 0.5, max: 0.5, r: this.cell * 0.4, c }); }
  text(x, y, t, c) { if (!this.reduced) this.particles.push({ x, y, text: t, vx: 0, vy: -this.cell * 1.6, life: 0.8, max: 0.8, c }); }

  stepParticles(ctx, dt) {
    const s = this.cell; const keep = [];
    for (const p of this.particles) {
      p.life -= dt; if (p.life <= 0) continue; keep.push(p);
      const a = clamp(p.life / p.max, 0, 1);
      if (p.ring) { ctx.strokeStyle = p.c; ctx.globalAlpha = a; ctx.lineWidth = Math.max(1, s * 0.1); ctx.beginPath(); ctx.arc(p.x, p.y, p.r + (1 - a) * s * 1.6, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; continue; }
      p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; p.vx *= 0.92; p.vy *= 0.92;
      ctx.globalAlpha = a;
      if (p.text) { ctx.fillStyle = p.c; ctx.font = `700 ${Math.max(11 * this.dpr, s * 0.55)}px Geist, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(p.text, p.x, p.y); }
      else { ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    this.particles = keep;
  }

  reset() { this.particles = []; this.shake = 0; this.flash = 0; this.cam.ready = false; }
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

/** Güç simgesi: yuvarlak köşeli rozet içinde çizim. */
export function drawPowerIcon(ctx, k, x, y, size) {
  const c = POWER_COLORS[k] || '#fff'; const r = size / 2;
  ctx.save();
  // düz renkli rozet, koyu şekil
  ctx.fillStyle = c; roundRect(ctx, x - r, y - r, size, size, size * 0.2); ctx.fill();
  ctx.fillStyle = '#0b0b0d'; ctx.strokeStyle = '#0b0b0d'; ctx.lineWidth = Math.max(1, size * 0.1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const u = size / 10;
  ctx.beginPath();
  if (k === 'speed') { ctx.moveTo(x + u * 0.8, y - u * 3.4); ctx.lineTo(x - u * 2, y + u * 0.4); ctx.lineTo(x, y + u * 0.4); ctx.lineTo(x - u * 0.8, y + u * 3.4); ctx.lineTo(x + u * 2, y - u * 0.6); ctx.lineTo(x, y - u * 0.6); ctx.closePath(); ctx.fill(); }
  else if (k === 'shield') { ctx.moveTo(x, y - u * 3.2); ctx.lineTo(x + u * 2.6, y - u * 2); ctx.quadraticCurveTo(x + u * 2.4, y + u * 2, x, y + u * 3.4); ctx.quadraticCurveTo(x - u * 2.4, y + u * 2, x - u * 2.6, y - u * 2); ctx.closePath(); ctx.fill(); }
  else if (k === 'ghost') { ctx.moveTo(x - u * 2.4, y + u * 3); ctx.lineTo(x - u * 2.4, y - u * 0.6); ctx.arc(x, y - u * 0.6, u * 2.4, Math.PI, 0); ctx.lineTo(x + u * 2.4, y + u * 3); ctx.lineTo(x + u * 1.2, y + u * 2); ctx.lineTo(x, y + u * 3); ctx.lineTo(x - u * 1.2, y + u * 2); ctx.closePath(); ctx.fill(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x - u * 0.9, y - u * 0.6, u * 0.5, 0, 7); ctx.arc(x + u * 0.9, y - u * 0.6, u * 0.5, 0, 7); ctx.fill(); }
  else if (k === 'magnet') { ctx.arc(x, y - u * 0.2, u * 2.2, Math.PI, 0, true); ctx.moveTo(x - u * 2.2, y - u * 0.2); ctx.lineTo(x - u * 2.2, y - u * 2.8); ctx.moveTo(x + u * 2.2, y - u * 0.2); ctx.lineTo(x + u * 2.2, y - u * 2.8); ctx.stroke(); }
  else if (k === 'double') { ctx.font = `800 ${size * 0.46}px Geist, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('×2', x, y + u * 0.3); }
  ctx.restore();
}

/** Seviye seçiminde haritanın küçük resmi. */
export function drawMapThumb(ctx, w, h, map) {
  const k = Math.min(w / map.w, h / map.h); const x0 = (w - map.w * k) / 2; const y0 = (h - map.h * k) / 2;
  ctx.fillStyle = FLOOR2; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = WALL;
  for (let i = 0; i < map.walls.length; i++) if (map.walls[i]) ctx.fillRect(x0 + (i % map.w) * k, y0 + ((i / map.w) | 0) * k, k + 0.5, k + 0.5);
  map.portals.forEach((p, n) => { ctx.fillStyle = n ? '#e879f9' : '#22d3ee'; for (const i of p) { ctx.beginPath(); ctx.arc(x0 + (i % map.w + 0.5) * k, y0 + (((i / map.w) | 0) + 0.5) * k, k, 0, Math.PI * 2); ctx.fill(); } });
  if (map.exit >= 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x0 + (map.exit % map.w) * k - k * 0.3, y0 + ((map.exit / map.w) | 0) * k - k * 0.3, k * 1.6, k * 1.6); }
}

/** Menü ve kostüm önizlemesi: kıvrılan bir yılan. */
export function drawShowcase(ctx, w, h, time, skinId, { reduced = false, cell = 18, len = 22, wave = 1 } = {}) {
  const skin = skinById(skinId);
  ctx.clearRect(0, 0, w, h);
  const pts = [];
  const t = reduced ? 0 : time / 1000;
  for (let k = 0; k < len * 3; k++) {
    const u = k / 3;
    const x = w * 0.84 - u * cell * 0.9 + (reduced ? 0 : (t * 40) % (cell * 0.9) * 0);
    const y = h / 2 + Math.sin(u * 0.45 - t * 3) * h * 0.22 * wave;
    pts.push([x, y, u]);
  }
  for (let k = pts.length - 1; k >= 0; k--) {
    const [x, y, u] = pts[k];
    const taper = 1 - (u / len) * 0.45;
    ctx.fillStyle = segmentColor(skin, u, len, time);
    ctx.beginPath(); ctx.arc(x, y, cell * 0.45 * taper, 0, Math.PI * 2); ctx.fill();
    if ((skin.pattern === 'dots' || skin.pattern === 'stars') && k % 5 === 0 && u > 1) { ctx.fillStyle = skin.pattern === 'stars' ? '#fff' : mix(skin.b, '#ffffff', 0.25); ctx.beginPath(); ctx.arc(x, y, cell * 0.08, 0, 7); ctx.fill(); }
  }
  const [hx, hy] = pts[0]; const [nx, ny] = pts[3];
  const ang = Math.atan2(hy - ny, hx - nx);
  ctx.fillStyle = segmentColor(skin, 0, len, time);
  ctx.beginPath(); ctx.arc(hx, hy, cell * 0.55, 0, Math.PI * 2); ctx.fill();
  for (const side of [-1, 1]) {
    const ex = hx + Math.cos(ang) * cell * 0.15 + Math.cos(ang + Math.PI / 2) * side * cell * 0.24;
    const ey = hy + Math.sin(ang) * cell * 0.15 + Math.sin(ang + Math.PI / 2) * side * cell * 0.24;
    ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(ex, ey, cell * 0.15, 0, 7); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(ex + Math.cos(ang) * cell * 0.05, ey + Math.sin(ang) * cell * 0.05, cell * 0.08, 0, 7); ctx.fill();
  }
}
