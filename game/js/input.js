/*
 * Denetimler: klavye (iki oyuncu: oklar ve WASD), oyun kolu (yön tuşları, sol çubuk, A/RT koşu),
 * dokunmatik kaydırma ve ekran yön tuşları. Yönler: 0 yukarı, 1 sağ, 2 aşağı, 3 sol.
 */
const ARROWS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
const WASD = { KeyW: 0, KeyD: 1, KeyS: 2, KeyA: 3 };

export class Controls {
  constructor({ onDir = () => {}, onBoost = () => {}, onPause = () => {}, onAny = () => {} } = {}) {
    this.onDir = onDir; this.onBoost = onBoost; this.onPause = onPause; this.onAny = onAny;
    this.twoPlayer = false; this.active = false;
    this.boostKeys = [new Set(), new Set()];
    this.pads = {}; this.swipe = null;
    this.key = this.key.bind(this); this.keyUp = this.keyUp.bind(this);
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('keydown', this.key);
      window.addEventListener('keyup', this.keyUp);
    }
  }

  reset() {
    this.swipe = null;
    for (let p = 0; p < 2; p++) {
      if (this.boostKeys[p].size) { this.boostKeys[p].clear(); this.onBoost(p, false); }
    }
  }

  key(e) {
    this.onAny();
    if (!this.active) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '')) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { this.onPause(); e.preventDefault(); return; }
    let p = -1; let d;
    if (e.code in ARROWS) { p = 0; d = ARROWS[e.code]; } else if (e.code in WASD) { p = this.twoPlayer ? 1 : 0; d = WASD[e.code]; }
    if (p >= 0) { this.onDir(p, d); e.preventDefault(); return; }
    const b = this.boostPlayer(e.code);
    if (b >= 0) { if (!e.repeat) { this.boostKeys[b].add(e.code); this.onBoost(b, true); } e.preventDefault(); }
  }

  keyUp(e) {
    const b = this.boostPlayer(e.code);
    if (b < 0) return;
    this.boostKeys[b].delete(e.code);
    if (!this.boostKeys[b].size) this.onBoost(b, false);
  }

  boostPlayer(code) {
    if (!this.twoPlayer) return ['Space', 'ShiftLeft', 'ShiftRight', 'Enter'].includes(code) ? 0 : -1;
    if (['Enter', 'ShiftRight', 'Slash', 'Numpad0'].includes(code)) return 0;
    if (['Space', 'ShiftLeft', 'KeyQ'].includes(code)) return 1;
    return -1;
  }

  /** Oyun kolları her karede yoklanır. */
  pollPads() {
    if (!this.active || this.padsBlocked || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    let list;
    // İzin politikası oyun kolunu engelliyorsa (SecurityError) bu oturumda bir daha yoklanmaz; oyun döngüsü kırılmaz
    try { list = navigator.getGamepads() || []; } catch (e) { this.padsBlocked = true; return; }
    const pads = Array.from(list).filter(Boolean);
    pads.forEach((gp, n) => {
      const p = this.twoPlayer ? Math.min(1, n) : 0;
      if (!this.twoPlayer && n > 0) return;
      const prev = this.pads[gp.index] || { dir: -1, boost: false, start: false };
      const b = (k) => Boolean(gp.buttons[k] && gp.buttons[k].pressed);
      let dir = b(12) ? 0 : b(15) ? 1 : b(13) ? 2 : b(14) ? 3 : -1;
      const ax = gp.axes[0] || 0; const ay = gp.axes[1] || 0;
      if (dir < 0 && Math.max(Math.abs(ax), Math.abs(ay)) > 0.55) dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 1 : 3) : (ay > 0 ? 2 : 0);
      if (dir >= 0 && dir !== prev.dir) this.onDir(p, dir);
      const boost = b(0) || b(7) || b(5);
      if (boost !== prev.boost) this.onBoost(p, boost);
      const start = b(9);
      if (start && !prev.start) this.onPause();
      this.pads[gp.index] = { dir, boost, start };
      if (dir >= 0 || boost) this.onAny();
    });
  }

  /** Kaydırma: parmak 22 pikselden fazla kayınca yön; kaldırmadan yeni kaydırmalar da sayılır. */
  attachSwipe(el) {
    const start = (e) => { this.onAny(); this.swipe = { x: e.clientX, y: e.clientY, id: e.pointerId }; };
    const move = (e) => {
      const s = this.swipe;
      if (!s || s.id !== e.pointerId || !this.active) return;
      const dx = e.clientX - s.x; const dy = e.clientY - s.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
      this.onDir(0, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
      this.swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const end = () => { this.swipe = null; };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** Ekran yön tuşları ve koşu düğmesi (data-dir, data-boost). */
  attachPad(root) {
    root.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onAny(); if (this.active) this.onDir(0, Number(b.dataset.dir)); }));
    root.querySelectorAll('[data-boost]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onAny(); if (this.active) this.onBoost(0, true); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => this.onBoost(0, false));
    });
  }
}
