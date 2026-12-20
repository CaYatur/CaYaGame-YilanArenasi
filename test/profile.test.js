/*
 * Profil: başarımlar, kostüm açılması, klasik ilerleme, günlük seri ve bozuk kayıttan güvenli birleştirme.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProfile, mergeProfile, record, skinUnlocked, skinFor, ACHIEVEMENTS } from '../game/js/profile.js';
import { SKINS } from '../game/js/skins.js';

test('klasik seviye geçişi ilerlemeyi açar, yıldız verir, 5. seviye zebrayı açar', () => {
  const p = newProfile();
  let r = record(p, { mode: 'classic', score: 400, levelScore: 400, maxLen: 14, foods: 8, cleared: true, level: 1, flawless: true, deaths: 0 });
  assert.equal(p.classic.unlocked, 2);
  assert.equal(p.classic.stars[1], 3);
  assert.ok(r.unlocked.includes('first-food') && r.unlocked.includes('flawless'));
  assert.equal(skinUnlocked(p, 'zebra'), false);
  r = record(p, { mode: 'classic', score: 3000, levelScore: 900, maxLen: 20, cleared: true, level: 5, deaths: 2 });
  assert.equal(p.classic.stars[5], 1);
  assert.ok(r.unlocked.includes('classic-5'));
  assert.equal(skinUnlocked(p, 'zebra'), true);
  assert.equal(skinFor('classic-5'), 'zebra');
});

test('günlük seri ardışık günlerde büyür, gün atlanınca sıfırlanır', () => {
  const p = newProfile();
  record(p, { mode: 'daily', score: 100, date: '20261218' });
  record(p, { mode: 'daily', score: 150, date: '20261219' });
  const r = record(p, { mode: 'daily', score: 90, date: '20261220' });
  assert.equal(p.daily.streak, 3);
  assert.ok(r.unlocked.includes('daily-streak-3'));
  record(p, { mode: 'daily', score: 200, date: '20261220' });
  assert.equal(p.daily.streak, 3, 'aynı gün seriyi artırmaz');
  assert.equal(p.daily.scores['20261220'], 200);
  record(p, { mode: 'daily', score: 10, date: '20261223' });
  assert.equal(p.daily.streak, 1);
  assert.equal(p.daily.bestStreak, 3);
});

test('arena: birincilik, takım, çevrim içi, seri ve leş başarımları', () => {
  const p = newProfile();
  let r = record(p, { mode: 'arena', score: 900, place: 1, players: 4, kills: 4, bestStreak: 3, online: true, humans: 2, powers: ['speed', 'shield'] });
  assert.ok(['arena-win', 'online-win', 'streak-3'].every((a) => r.unlocked.includes(a)));
  r = record(p, { mode: 'arena', score: 300, place: 3, players: 4, teams: true, teamWon: true, kills: 6, powers: ['ghost', 'magnet', 'double'] });
  assert.ok(r.unlocked.includes('team-win') && r.unlocked.includes('kills-10') && r.unlocked.includes('power-all'));
  assert.equal(skinUnlocked(p, 'ice'), true);
  assert.equal(p.best.arena, 900);
});

test('bozuk ya da eski kayıt güvenle birleşir; kilitli kostüm seçili kalamaz', () => {
  const p = mergeProfile({ stats: { games: 3 }, classic: { unlocked: 99 }, skin: 'galaxy', settings: { sound: false } });
  assert.equal(p.stats.games, 3);
  assert.equal(p.stats.kills, 0);
  assert.equal(p.classic.unlocked, 15);
  assert.equal(p.skin, 'mint');
  assert.equal(p.settings.sound, false);
  assert.equal(p.settings.fx, 'high');
  assert.deepEqual(mergeProfile(null), newProfile());
  assert.equal(new Set(ACHIEVEMENTS).size, ACHIEVEMENTS.length);
  for (const s of SKINS) if (s.unlock) assert.ok(ACHIEVEMENTS.includes(s.unlock), s.id);
});
