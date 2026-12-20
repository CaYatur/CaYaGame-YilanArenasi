/*
 * Oyuncu profili: istatistikler, klasik ilerleme, günlük seri, başarımlar, kostüm ve ayarlar.
 * Saf fonksiyonlar; kayıt/yükleme main.js'te (bulut kayıt ya da yerel depo).
 */
import { SKINS, SKIN_IDS } from './skins.js';
import { LEVELS } from './engine/maps.js';
import { POWERS } from './engine/sim.js';

export const ACHIEVEMENTS = [
  'first-food', 'classic-5', 'classic-15', 'flawless', 'long-50', 'long-100', 'endless-1000', 'daily-first', 'daily-streak-3',
  'daily-streak-7', 'arena-win', 'online-win', 'kills-10', 'kills-50', 'streak-3', 'team-win', 'power-all', 'gold-10',
];
export const LEADERBOARDS = ['classic-score', 'endless-score', 'arena-score', 'longest', 'daily-streak'];

export function newProfile() {
  return {
    v: 1,
    stats: { games: 0, foods: 0, golds: 0, kills: 0, deaths: 0, longest: 0, arenaWins: 0, onlineWins: 0, teamWins: 0, rounds: 0, powers: {} },
    best: { classic: 0, endless: 0, arena: 0, daily: 0 },
    classic: { unlocked: 1, stars: {}, best: {} },
    daily: { last: null, streak: 0, bestStreak: 0, scores: {} },
    ach: {},
    skin: 'mint',
    settings: { sound: true, fx: 'high', grid: true, dpad: 'auto', botLevel: 'normal', bots: 3, style: 'pillars', minutes: 3, teams: false, twoPlayer: false, skin2: 'ember' },
  };
}

/** Kayıttan gelen (belki eski ya da bozuk) profili güvenle birleştirir. */
export function mergeProfile(raw) {
  const base = newProfile();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  out.stats = { ...base.stats, ...(raw.stats || {}), powers: { ...((raw.stats && raw.stats.powers) || {}) } };
  out.best = { ...base.best, ...(raw.best || {}) };
  out.classic = { ...base.classic, ...(raw.classic || {}) };
  out.classic.unlocked = Math.max(1, Math.min(LEVELS.length, out.classic.unlocked | 0));
  out.daily = { ...base.daily, ...(raw.daily || {}) };
  out.ach = { ...(raw.ach || {}) };
  out.settings = { ...base.settings, ...(raw.settings || {}) };
  if (!SKIN_IDS.includes(out.skin) || !skinUnlocked(out, out.skin)) out.skin = 'mint';
  return out;
}

export function skinUnlocked(p, id) {
  const s = SKINS.find((k) => k.id === id);
  return Boolean(s && (!s.unlock || p.ach[s.unlock]));
}

/** Başarımı açar; yeni açıldıysa true. */
function grant(p, id, list) { if (!p.ach[id]) { p.ach[id] = Date.now(); list.push(id); } }

function dayDiff(a, b) {
  const d = (k) => Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8));
  return Math.round((d(b) - d(a)) / 86400000);
}

/**
 * Bir oyunun sonucunu profile işler. Dönüş: { unlocked: [başarım], records: { classic, endless, arena, longest } }.
 * r: { mode, score, maxLen, foods, golds, kills, deaths, bestStreak, powers: [k], place, players, online, humans, teams, teamWon, level, cleared, flawless, date }
 */
export function record(p, r) {
  const unlocked = []; const records = {};
  const st = p.stats;
  st.games++;
  st.foods += r.foods || 0; st.golds += r.golds || 0; st.kills += r.kills || 0; st.deaths += r.deaths || 0;
  for (const k of r.powers || []) if (POWERS.includes(k)) st.powers[k] = true;
  if ((r.maxLen || 0) > st.longest) { st.longest = r.maxLen; records.longest = r.maxLen; }

  if (r.mode === 'classic') {
    if (r.score > p.best.classic) { p.best.classic = r.score; records.classic = r.score; }
    if (r.cleared) {
      const lv = r.level;
      const stars = r.flawless ? 3 : (r.deaths || 0) <= 1 ? 2 : 1;
      p.classic.stars[lv] = Math.max(p.classic.stars[lv] || 0, stars);
      p.classic.best[lv] = Math.max(p.classic.best[lv] || 0, r.levelScore || 0);
      p.classic.unlocked = Math.max(p.classic.unlocked, Math.min(LEVELS.length, lv + 1));
      if (lv >= 5) grant(p, 'classic-5', unlocked);
      if (lv >= LEVELS.length) grant(p, 'classic-15', unlocked);
      if (r.flawless) grant(p, 'flawless', unlocked);
    }
  } else if (r.mode === 'endless') {
    if (r.score > p.best.endless) { p.best.endless = r.score; records.endless = r.score; }
    if (r.score >= 1000) grant(p, 'endless-1000', unlocked);
  } else if (r.mode === 'daily') {
    const day = r.date;
    if (p.daily.last !== day) {
      p.daily.streak = p.daily.last && dayDiff(p.daily.last, day) === 1 ? p.daily.streak + 1 : 1;
      p.daily.last = day;
      p.daily.bestStreak = Math.max(p.daily.bestStreak, p.daily.streak);
      records.dailyStreak = p.daily.streak;
    }
    const prev = p.daily.scores[day] || 0;
    if (r.score > prev) p.daily.scores[day] = r.score;
    // yalnız son 30 günü tut
    const keys = Object.keys(p.daily.scores).sort();
    while (keys.length > 30) delete p.daily.scores[keys.shift()];
    if (r.score > p.best.daily) p.best.daily = r.score;
    grant(p, 'daily-first', unlocked);
    if (p.daily.streak >= 3) grant(p, 'daily-streak-3', unlocked);
    if (p.daily.streak >= 7) grant(p, 'daily-streak-7', unlocked);
  } else if (r.mode === 'arena') {
    st.rounds++;
    if (r.score > p.best.arena) { p.best.arena = r.score; records.arena = r.score; }
    const won = r.teams ? r.teamWon : r.place === 1;
    if (won && (r.players || 0) >= 2) {
      st.arenaWins++; grant(p, 'arena-win', unlocked);
      if (r.teams) { st.teamWins++; grant(p, 'team-win', unlocked); }
    }
    if (r.online && (r.humans || 0) >= 2 && r.place === 1) { st.onlineWins++; grant(p, 'online-win', unlocked); }
    if ((r.bestStreak || 0) >= 3) grant(p, 'streak-3', unlocked);
  }
  if (st.foods >= 1) grant(p, 'first-food', unlocked);
  if (st.longest >= 50) grant(p, 'long-50', unlocked);
  if (st.longest >= 100) grant(p, 'long-100', unlocked);
  if (st.kills >= 10) grant(p, 'kills-10', unlocked);
  if (st.kills >= 50) grant(p, 'kills-50', unlocked);
  if (POWERS.every((k) => st.powers[k])) grant(p, 'power-all', unlocked);
  if (st.golds >= 10) grant(p, 'gold-10', unlocked);
  return { unlocked, records };
}

/** Bir başarımın açtığı kostüm. */
export function skinFor(achId) { const s = SKINS.find((k) => k.unlock === achId); return s ? s.id : null; }
