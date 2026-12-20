/*
 * Sesler WebAudio ile anında üretilir (dosya yok). İlk dokunuş/tuşla açılır.
 */
export class Sfx {
  constructor() { this.enabled = true; this.ctx = null; this.master = null; this.combo = 0; this.lastBoost = 0; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.32;
      const comp = this.ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(this.ctx.destination);
    } catch (_) { this.ctx = null; }
  }

  tone(freq, dur, { type = 'triangle', vol = 0.5, at = 0, slide = 0, attack = 0.005 } = {}) {
    const c = this.ctx; const t = c.currentTime + at;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur, { vol = 0.4, at = 0, freq = 1200, q = 0.8, sweep = 0.3 } = {}) {
    const c = this.ctx; const t = c.currentTime + at;
    const len = Math.max(1, Math.floor(c.sampleRate * dur)); const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * sweep), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t);
  }

  play(name, opt = {}) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'eat': { this.combo = Math.min(12, this.combo + 1); const f = 520 * Math.pow(2, this.combo / 24); this.tone(f, 0.09, { type: 'square', vol: 0.16 }); this.tone(f * 1.5, 0.08, { vol: 0.12, at: 0.03 }); clearTimeout(this.ct); this.ct = setTimeout(() => { this.combo = 0; }, 900); break; }
      case 'gold': [880, 1175, 1568].forEach((f, k) => this.tone(f, 0.22, { vol: 0.22, at: k * 0.06 })); break;
      case 'drop': this.tone(700, 0.05, { type: 'sine', vol: 0.08 }); break;
      case 'power': [392, 523, 659, 784].forEach((f, k) => this.tone(f, 0.16, { type: 'square', vol: 0.12, at: k * 0.05 })); break;
      case 'shield': this.tone(300, 0.25, { type: 'sine', vol: 0.3, slide: 2.5 }); break;
      case 'die': this.noise(0.45, { vol: 0.5, freq: 900, sweep: 0.15 }); this.tone(220, 0.5, { type: 'sawtooth', vol: 0.18, slide: 0.25 }); break;
      case 'kill': this.tone(110, 0.18, { type: 'sine', vol: 0.5, slide: 0.5 }); this.tone(1046, 0.12, { type: 'square', vol: 0.1, at: 0.04 }); break;
      case 'other-die': this.noise(0.2, { vol: 0.15, freq: 600, sweep: 0.3 }); break;
      case 'exit': [523, 659, 784].forEach((f, k) => this.tone(f, 0.14, { vol: 0.18, at: k * 0.07 })); break;
      case 'clear': [523, 659, 784, 1046, 784, 1046].forEach((f, k) => this.tone(f, 0.18, { type: k > 3 ? 'square' : 'triangle', vol: 0.2, at: k * 0.09 })); break;
      case 'count': this.tone(opt.go ? 988 : 660, opt.go ? 0.3 : 0.12, { type: 'square', vol: 0.15 }); break;
      case 'boost': { const n = Date.now(); if (n - this.lastBoost < 300) break; this.lastBoost = n; this.noise(0.25, { vol: 0.08, freq: 2400, sweep: 0.5, q: 2 }); break; }
      case 'ui': this.tone(880, 0.05, { type: 'sine', vol: 0.1 }); break;
      case 'join': this.tone(660, 0.1, { vol: 0.15 }); this.tone(990, 0.12, { vol: 0.15, at: 0.08 }); break;
      case 'ach': [784, 988, 1175, 1568].forEach((f, k) => this.tone(f, 0.25, { type: 'sine', vol: 0.2, at: k * 0.08 })); break;
      case 'over': [523, 440, 349, 262].forEach((f, k) => this.tone(f, 0.22, { vol: 0.18, at: k * 0.12 })); break;
      default: break;
    }
  }
}
