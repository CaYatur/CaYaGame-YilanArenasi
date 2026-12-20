/*
 * Kostümler: iki renk + desen. Bazıları başarımla açılır.
 * Desenler çizimde (render.js) uygulanır: solid, stripes, dots, bands, rainbow, stars, scales, glow.
 */
export const SKINS = [
  { id: 'mint', a: '#34d399', b: '#0ea5a4', pattern: 'scales' },
  { id: 'ember', a: '#fb923c', b: '#dc2626', pattern: 'solid' },
  { id: 'sky', a: '#7dd3fc', b: '#2563eb', pattern: 'scales' },
  { id: 'violet', a: '#c4b5fd', b: '#7c3aed', pattern: 'dots' },
  { id: 'sun', a: '#fde047', b: '#f59e0b', pattern: 'bands' },
  { id: 'rose', a: '#fda4af', b: '#e11d48', pattern: 'dots' },
  { id: 'lime', a: '#d9f99d', b: '#65a30d', pattern: 'bands' },
  { id: 'neon', a: '#67e8f9', b: '#d946ef', pattern: 'glow', unlock: 'arena-win' },
  { id: 'zebra', a: '#f8fafc', b: '#1e293b', pattern: 'stripes', unlock: 'classic-5' },
  { id: 'tiger', a: '#fdba74', b: '#1c1917', pattern: 'stripes', unlock: 'kills-50' },
  { id: 'galaxy', a: '#a78bfa', b: '#1e1b4b', pattern: 'stars', unlock: 'daily-streak-3' },
  { id: 'rainbow', a: '#f472b6', b: '#60a5fa', pattern: 'rainbow', unlock: 'long-100' },
  { id: 'ice', a: '#e0f2fe', b: '#38bdf8', pattern: 'glow', unlock: 'power-all' },
  { id: 'lava', a: '#fde68a', b: '#b91c1c', pattern: 'stripes', unlock: 'gold-10' },
  { id: 'royal', a: '#fef08a', b: '#a16207', pattern: 'scales', unlock: 'classic-15' },
];
export const SKIN_IDS = SKINS.map((s) => s.id);
export const skinById = (id) => SKINS.find((s) => s.id === id) || SKINS[0];
export const TEAM_COLORS = [{ a: '#fca5a5', b: '#dc2626' }, { a: '#93c5fd', b: '#2563eb' }];
