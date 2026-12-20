/*
 * Haritalar: her seviyede başlangıç önü açık, çıkış ulaşılabilir, boş alan yeterli; arena ve günlük haritalar tutarlı.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, LEVELS, ARENA_STYLES, reachable, stepRaw, blocked, dailyRules, dateKey } from '../game/js/engine/maps.js';

function check(m) {
  const free = m.walls.reduce((a, v) => a + (v ? 0 : 1), 0);
  assert.ok(free / (m.w * m.h) > 0.6, `${m.key}: boş alan`);
  assert.ok(m.spawn && !blocked(m, m.spawn.i), `${m.key}: başlangıç`);
  let c = m.spawn.i;
  for (let k = 0; k < 6; k++) { c = stepRaw(m, c, m.spawn.dir); assert.ok(!blocked(m, c), `${m.key}: başlangıç önü açık`); }
  const { seen, count } = reachable(m, m.spawn.i);
  const open = [...m.walls].map((v, i) => (!v && m.portalAt[i] < 0 && !m.portals.some(([a, b]) => a === i || b === i) ? 1 : 0)).reduce((a, b) => a + b, 0);
  assert.equal(count, open, `${m.key}: bütün boş hücreler ulaşılabilir`);
  return seen;
}

test('15 klasik seviye: ulaşılabilir çıkış, artan hız ve hedef', () => {
  assert.equal(LEVELS.length, 15);
  let prev = 0;
  for (const L of LEVELS) {
    const m = buildMap('c:' + L.id);
    const seen = check(m);
    assert.ok(m.exit >= 0 && seen[m.exit], `seviye ${L.id}: çıkış`);
    assert.ok(L.speed >= prev); prev = L.speed;
    for (const [a, b] of m.portals) { assert.ok(m.portalAt[a] >= 0 && m.portalAt[b] >= 0, `seviye ${L.id}: kapı çıkışı`); }
  }
});

test('arena haritaları her boyda kurulur', () => {
  for (const s of ARENA_STYLES) for (const z of [0, 1, 2]) { const m = buildMap(`a:${s}:${z}`); check(m); assert.equal(m.wrap, false); }
});

test('günlük harita bir yıl boyunca kurulur ve kurallar tarihten belirlenir', () => {
  const twists = new Set();
  const d = new Date(Date.UTC(2026, 0, 1));
  for (let k = 0; k < 365; k++) {
    const key = dateKey(new Date(d.getTime() + k * 86400000));
    check(buildMap('d:' + key));
    twists.add(dailyRules(key).twist);
  }
  assert.equal(twists.size, 5, 'beş kural da çıkıyor');
  assert.deepEqual(dailyRules('20261220'), dailyRules('20261220'));
});
