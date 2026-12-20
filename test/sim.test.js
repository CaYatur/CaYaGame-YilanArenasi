/*
 * Simülasyon kuralları: hareket, büyüme, çarpışmalar, kafa kafaya, takım, güçler, klasik çıkış,
 * anlık görüntü (host devri) ve gövde sıkıştırma.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, makeConfig, encodeBody, decodeBody, POWER_TICKS, TICK_RATE } from '../game/js/engine/sim.js';
import { buildMap, stepRaw } from '../game/js/engine/maps.js';

const U = 0; const R = 1; const D = 2; const L = 3;

/** Boş arena (40x26), her tikte bir hücre, yem ve güç yok. */
function arena(extra = {}) {
  return new Sim(makeConfig('arena', { mapKey: 'a:open:0', seed: 5, override: { speed: 20, foods: 0, perSnake: 0, gold: 0, items: false, ...extra } }));
}
const at = (sim, x, y) => y * sim.map.w + x;
/** Yılanı elle yerleştirir: baştan kuyruğa hücreler. */
function place(sim, id, cells, dir, more = {}) {
  const s = sim.snake(id) || sim.addSnake({ id, name: id });
  Object.assign(s, { body: cells.map(([x, y]) => at(sim, x, y)), dir, q: [], acc: 0, alive: true, inv: 0, grow: 0 }, more);
  return s;
}
const line = (x, y, n, dx = -1, dy = 0) => Array.from({ length: n }, (_, k) => [x + k * dx, y + k * dy]);

test('yılan her tikte bir hücre ilerler, yem büyütür ve puan verir', () => {
  const sim = arena();
  const s = place(sim, 'a', line(10, 10, 4), R);
  sim.foods.push({ i: at(sim, 12, 10), k: 0, x: 0 });
  sim.step();
  assert.equal(s.body[0], at(sim, 11, 10));
  assert.equal(s.body.length, 4);
  sim.step();
  assert.equal(s.score, 10);
  assert.equal(s.grow, 1);
  sim.step();
  assert.equal(s.body.length, 5);
  assert.equal(sim.foods.length, 0);
});

test('geri dönüş yok sayılır, dönüşler sıraya girer', () => {
  const sim = arena();
  const s = place(sim, 'a', line(10, 10, 4), R);
  sim.input('a', L); assert.equal(s.q.length, 0);
  sim.input('a', U); sim.input('a', L);
  assert.deepEqual(s.q, [U, L]);
  sim.step(); sim.step();
  assert.equal(s.body[0], at(sim, 9, 9));
});

test('kendi çekilen kuyruğuna girmek serbest, gövdeye girmek ölüm', () => {
  const sim = arena();
  // 2x2 kare: baş (10,10) sağa bakıyor, kuyruk (10,11)
  const s = place(sim, 'a', [[10, 10], [11, 10], [11, 11], [10, 11]], D);
  s.dir = D; // aşağı: kuyruğun hücresi, kuyruk çekiliyor
  sim.step();
  assert.equal(s.alive, true);
  const t = place(sim, 'b', [[20, 10], [21, 10], [21, 11], [20, 11], [19, 11]], D);
  sim.step();
  assert.equal(t.alive, false, 'kuyruk çekilmiyorsa (uzun gövde) ölüm');
});

test('duvara çarpan ölür; klasik kipte tur biter', () => {
  const sim = new Sim(makeConfig('classic', { level: 1, override: { speed: 20, foods: 0, gold: 0 } }));
  const s = sim.snakes.length ? sim.snakes[0] : sim.addSnake({ id: 'p' });
  Object.assign(s, { body: [at(sim, 1, 5), at(sim, 2, 5), at(sim, 3, 5)], dir: L, q: [] });
  sim.step();
  assert.equal(s.alive, false);
  assert.equal(sim.phase, 'dead');
});

test('gövdeye çarpan ölür, gövde sahibi leş puanı alır, ölen yeme dönüşür', () => {
  const sim = arena();
  const a = place(sim, 'a', line(10, 10, 8), R);
  const b = place(sim, 'b', line(8, 12, 3, 0, 1).map(([x, y]) => [x, y]).reverse().map(([x, y]) => [x, y]), U);
  // b'nin başı (8,12)'den yukarı: (8,11) boş, sonra (8,10) a'nın gövdesi
  b.body = [at(sim, 8, 11), at(sim, 8, 12), at(sim, 8, 13)]; b.dir = U;
  sim.step();
  assert.equal(b.alive, false);
  assert.equal(a.kills, 1);
  assert.ok(a.score >= 100);
  assert.ok(sim.foods.some((f) => f.k === 2), 'dökülen yem');
  assert.ok(b.respawn > sim.tick, 'arenada yeniden doğar');
  for (let k = 0; k < 3 * TICK_RATE + 1; k++) sim.step();
  assert.equal(b.alive, true);
  assert.ok(b.inv > 0, 'doğunca kısa koruma');
});

test('kafa kafaya: uzun olan kazanır, eşitse ikisi de ölür, yer değiştirme de sayılır', () => {
  let sim = arena();
  let a = place(sim, 'a', line(10, 10, 6), R);
  let b = place(sim, 'b', line(12, 10, 4, 1, 0), L);
  sim.step();
  assert.equal(a.alive, true); assert.equal(b.alive, false); assert.equal(a.kills, 1);

  sim = arena();
  a = place(sim, 'a', line(10, 10, 4), R);
  b = place(sim, 'b', line(12, 10, 4, 1, 0), L);
  sim.step();
  assert.equal(a.alive, false); assert.equal(b.alive, false);

  sim = arena();
  a = place(sim, 'a', line(10, 10, 5), R);
  b = place(sim, 'b', line(11, 10, 3, 1, 0), L);
  sim.step();
  assert.equal(a.alive, true, 'yer değiştirmede uzun kazanır'); assert.equal(b.alive, false);
});

test('takım kipinde takım arkadaşları birbirinin içinden geçer', () => {
  const sim = arena({ teams: true });
  const a = place(sim, 'a', line(10, 10, 8), R, { team: 0 });
  const b = place(sim, 'b', [[8, 11], [8, 12], [8, 13]], U, { team: 0 });
  sim.step(); sim.step();
  assert.equal(b.alive, true);
  const c = place(sim, 'c', [[14, 9], [14, 8], [14, 7]], D, { team: 1 });
  const ahead = a.body[1];
  c.body = [stepRaw(sim.map, ahead, U), stepRaw(sim.map, stepRaw(sim.map, ahead, U), U)]; c.dir = D;
  sim.step();
  assert.equal(c.alive, false, 'rakip takım gövdesi katı');
});

test('hayalet gövdelerden geçer, kalkan duvardan sektirir', () => {
  let sim = arena();
  place(sim, 'a', line(10, 10, 8), R);
  const g = place(sim, 'g', [[8, 11], [8, 12], [8, 13]], U);
  g.pw.ghost = 10;
  sim.step();
  assert.equal(g.alive, true);

  sim = arena();
  const s = place(sim, 's', line(1, 5, 3, 1, 0), L);
  s.pw.shield = POWER_TICKS.shield;
  sim.step();
  assert.equal(s.alive, true);
  assert.equal(s.pw.shield, 0);
  assert.ok(s.dir === U || s.dir === D, 'yana döndü');
});

test('güç toplanır, süresi biter; mıknatıs yemleri çeker; koşmak uzunluk harcar', () => {
  const sim = arena({ boost: true });
  const s = place(sim, 'a', line(10, 10, 10), R);
  sim.items.push({ i: at(sim, 11, 10), k: 3, x: 9999 }); // mıknatıs
  sim.step();
  assert.ok(s.pw.magnet > 0);
  sim.foods.push({ i: at(sim, 16, 14), k: 0, x: 0 });
  const before = sim.dist(sim.foods[0].i, s.body[0]);
  sim.step(); sim.step();
  assert.ok(sim.dist(sim.foods[0].i, s.body[0]) < before + 2, 'yem yaklaşıyor');
  const len = s.body.length + s.grow;
  s.dir = D; s.boost = true;
  for (let k = 0; k < 16; k++) sim.step();
  assert.ok(s.body.length + s.grow < len, 'koşu halka döktü');
});

test('klasik: hedef yem yenince çıkış açılır, çıkışa giren seviyeyi geçer', () => {
  const sim = new Sim(makeConfig('classic', { level: 1, override: { speed: 20, foods: 0, gold: 0 } }));
  const s = sim.addSnake({ id: 'p' });
  assert.equal(sim.cfg.goal, 8);
  sim.eaten = 7;
  const next = stepRaw(sim.map, s.body[0], s.dir);
  sim.foods.push({ i: next, k: 0, x: 0 });
  sim.step();
  assert.equal(sim.exitOpen, true);
  const ex = sim.map.exit;
  s.body = [stepRaw(sim.map, ex, L), stepRaw(sim.map, stepRaw(sim.map, ex, L), L)]; s.dir = R; s.q = [];
  sim.step();
  assert.equal(sim.phase, 'clear');
});

test('günlük meydan okuma tarihten aynı kurulur', () => {
  const a = makeConfig('daily', { date: '20261220' });
  const b = makeConfig('daily', { date: '20261220' });
  const c = makeConfig('daily', { date: '20261221' });
  assert.deepEqual(a, b);
  assert.notEqual(JSON.stringify(a), JSON.stringify(c));
  assert.equal(a.duration, 120 * TICK_RATE);
  const s1 = new Sim(a); s1.addSnake({ id: 'p' }); const s2 = new Sim(b); s2.addSnake({ id: 'p' });
  for (let k = 0; k < 100; k++) { s1.step(); s2.step(); }
  assert.deepEqual(s1.snapshot(), s2.snapshot());
});

test('anlık görüntüden kurulan simülasyon aynen sürer (host devri)', () => {
  const sim = new Sim(makeConfig('arena', { mapKey: 'a:rooms:1', seed: 77, teams: true }));
  for (let k = 0; k < 5; k++) sim.addSnake({ id: 'b' + k, name: 'B' + k, team: k % 2, bot: ['easy', 'normal', 'hard'][k % 3] });
  for (let k = 0; k < 300; k++) sim.step();
  const snap = JSON.parse(JSON.stringify(sim.snapshot()));
  const copy = Sim.restore(snap);
  assert.deepEqual(copy.snapshot(), sim.snapshot());
  for (let k = 0; k < 300; k++) { sim.step(); copy.step(); }
  assert.deepEqual(copy.snapshot(), sim.snapshot(), 'aynı tohum ve durum: aynı gelecek');
  assert.ok(JSON.stringify(snap).length < 16 * 1024, 'mesaj sınırının altında');
});

test('gövde sıkıştırma sarmalama ve kapıyı taşır', () => {
  const m = buildMap('c:14'); // sarmalı ve kapılı
  const body = []; let c = 0 * m.w + 3;
  for (let k = 0; k < 12; k++) { body.push(c); c = stepRaw(m, c, L); }
  body.push(m.portals[0][0] + 1);
  const enc = encodeBody(m, body);
  assert.deepEqual(decodeBody(m, enc), body);
  assert.ok(enc.length < body.length);
});

test('robot maçı: kimse sıkışmaz, zor botlar kolaylardan iyi', () => {
  const totals = { easy: 0, hard: 0 }; const deaths = { easy: 0, hard: 0 };
  for (const seed of [1, 2, 3]) {
    const sim = new Sim(makeConfig('arena', { mapKey: 'a:pillars:1', seed, minutes: 2 }));
    for (let k = 0; k < 6; k++) sim.addSnake({ id: 'b' + k, bot: k % 2 ? 'hard' : 'easy' });
    while (sim.phase === 'play') sim.step();
    for (const s of sim.snakes) { totals[s.bot] += s.score; deaths[s.bot] += s.deaths; }
    assert.equal(sim.phase, 'over');
  }
  assert.ok(totals.hard > totals.easy, `zor ${totals.hard} > kolay ${totals.easy}`);
  assert.ok(deaths.hard <= deaths.easy, `zor ölüm ${deaths.hard} <= kolay ${deaths.easy}`);
});
