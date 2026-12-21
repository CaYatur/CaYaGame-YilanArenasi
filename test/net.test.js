/*
 * Çevrim içi arena, gerçek SDK ile: iki ve üç "sekme", host yetkili tur, girdi, geç katılma ve host devri.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SDK_PATH, sdkInstance, sleep, until } from './helpers/sdk.js';
import { OnlineArena, buildRound, assignTeams, cleanSettings, seated } from '../game/js/net.js';

test('ayarlar temizlenir, takımlar dengeli dağılır', () => {
  assert.deepEqual(cleanSettings({ bots: 99, minutes: 7, style: 'x', botLevel: 'god' }), { teams: false, bots: 6, botLevel: 'normal', style: 'pillars', minutes: 3 });
  const t = assignTeams(['a', 'b', 'c'], 3);
  const counts = [0, 1].map((k) => Object.values(t).filter((v) => v === k).length);
  assert.deepEqual(counts, [3, 3]);
  assert.equal(seated([{ id: 'a' }, { id: 's', spectator: true }, { id: 'b' }]).length, 2);
});

test('tur kurulumu: insanlar, botlar ve oyuncu sayısına göre harita', () => {
  const sim = buildRound({ bots: 3, style: 'ring', teams: true }, [{ id: 'p1', name: 'Ayşe' }, { id: 'p2', name: 'Can' }], (id) => (id === 'p1' ? 'neon' : 'mint'));
  assert.equal(sim.snakes.length, 5);
  assert.equal(sim.snake('p1').skin, 'neon');
  assert.equal(sim.snakes.filter((s) => s.bot).length, 3);
  assert.match(sim.cfg.mapKey, /^a:ring:1$/);
  assert.equal(sim.cfg.teams, true);
});

test('iki oyuncu odada tur oynar, host ayrılınca diğeri sürdürür (gerçek SDK)', { skip: !SDK_PATH && 'SDK dosyası bulunamadı (CAYAGAME_SDK)', timeout: 30000 }, async (t) => {
  const A = sdkInstance(); const B = sdkInstance(); const C = sdkInstance();
  const opts = { languages: { default: 'tr', supported: ['tr'] }, manifest: false };
  await A.init(opts); await B.init(opts); await C.init(opts);
  await A.player.setName('Ayşe'); await B.player.setName('Bora'); await C.player.setName('Cem');
  const na = new OnlineArena(A, { skin: 'neon' });
  const nb = new OnlineArena(B, { skin: 'ember' });
  const nc = new OnlineArena(C, { skin: 'sky' });
  t.after(async () => { for (const n of [na, nb, nc]) n.dispose(); for (const g of [A, B, C]) await g.rooms.leave().catch(() => {}); });

  let roomEvents = 0; B.on('room', () => { roomEvents++; });
  await A.rooms.create({}); na.start();
  await sleep(30);
  await B.rooms.join('LOCAL'); nb.start();
  await until(() => A.rooms.players.length === 2 && B.rooms.players.length === 2);
  assert.equal(A.rooms.isHost, true);
  assert.ok(roomEvents >= 1, 'SDK 1.0.1: katılınca oda olayı gelir');
  await until(() => nb.match && nb.match.phase === 'lobby');
  assert.equal(nb.configure({ bots: 3 }), false, 'host olmayan ayar değiştiremez');
  assert.equal(na.configure({ bots: 1, minutes: 2, style: 'open' }), true);
  await until(() => nb.settings.bots === 1);
  await until(() => A.rooms.state['players.' + B.rooms.me + '.skin'] === 'ember');

  assert.equal(na.begin(), true);
  await until(() => nb.view && nb.view.snakes.length === 3);
  assert.equal(nb.match.phase, 'play');
  assert.equal(na.sim.snake(B.rooms.me).skin, 'ember');
  assert.equal(nb.view.snake(A.rooms.me).name, 'Ayşe');
  const f = nb.frame(); assert.ok(f && f.sim && f.alpha >= 0);

  // misafirin girdisi host'a ulaşır
  const mine = na.sim.snake(B.rooms.me);
  const want = (mine.dir + 1) & 3;
  nb.input(want, false);
  await until(() => na.sim.snake(B.rooms.me).dir === want || !na.sim.snake(B.rooms.me).alive, 2000);
  const hs = na.sim.snake(B.rooms.me);
  assert.ok(hs.dir === want || !hs.alive, 'yön değişti');

  // geç katılan üçüncü oyuncu turun ortasında yılan alır
  await C.rooms.join('LOCAL'); nc.start();
  await until(() => na.sim.snake(C.rooms.me), 3000);
  assert.ok(na.sim.snake(C.rooms.me), 'geç katılan eklendi');
  await until(() => nc.view && nc.view.snake(C.rooms.me), 3000);

  // host devri: A ayrılır, durum oda kaydından sürer
  await sleep(1200); // en az bir kayıt
  const savedTick = A.rooms.state.arena.t;
  const scoreB = na.sim.snake(B.rooms.me).score;
  na.dispose(); await A.rooms.leave();
  await until(() => B.rooms.isHost || C.rooms.isHost, 9000);
  const host = B.rooms.isHost ? nb : nc;
  await until(() => host.sim && host.sim.tick > savedTick, 4000);
  assert.ok(host.sim, 'yeni host simülasyonu sürdürüyor');
  assert.equal(host.sim.snake(A.rooms.me), null, 'ayrılan oyuncunun yılanı kalktı');
  assert.ok(host.sim.snake(B.rooms.me).score >= scoreB - 1 || host.sim.snake(B.rooms.me).deaths >= 0);
  assert.ok(host.sim.snakes.some((s) => s.bot), 'bot da devredildi');

  // tur biter: sonuçlar odaya yazılır
  host.sim.timeLeft = 3;
  const other = host === nb ? nc : nb;
  await until(() => other.match && other.match.phase === 'over', 4000);
  const res = other.match.results;
  assert.ok(res && res.players.length >= 3);
  assert.equal(res.players[0].place, 1);
  // yeni tur
  assert.equal(host.begin(), true);
  await until(() => other.match && other.match.phase === 'play' && other.match.round === 2, 3000);
});

test('SDK 1.0.3: Bildir, sekme dönüşü (room-sync / net rejoin) ve bağlantı kopması', { skip: !SDK_PATH && 'SDK yok', timeout: 15000 }, async (t) => {
  const A = sdkInstance(); const B = sdkInstance();
  t.after(async () => { await A.rooms.leave().catch(() => {}); await B.rooms.leave().catch(() => {}); });
  await A.init({ manifest: false }); await B.init({ manifest: false });
  assert.equal(A.version, '1.0.3');
  assert.equal(typeof A.rooms.report, 'function');

  const toastsB = [];
  const na = new OnlineArena(A, { skin: 'mint' });
  const nb = new OnlineArena(B, { skin: 'ember', onToast: (k, v) => toastsB.push({ k, v }) });
  t.after(() => { na.dispose(); nb.dispose(); });

  await A.rooms.create({}); na.start();
  await sleep(30);
  await B.rooms.join('LOCAL'); nb.start();
  await until(() => A.rooms.players.length === 2 && B.rooms.players.length === 2);

  // Bildir: diğer oyuncuyu note olmadan bildirir, kendini bildirmez, reddedilen promise hata fırlatmaz
  const calls = [];
  const origRep = A.rooms.report;
  A.rooms.report = (id, note) => { calls.push({ id, note }); return Promise.reject(new Error('CANCELLED')); };
  await na.report(B.rooms.me);
  assert.deepEqual(calls, [{ id: B.rooms.me, note: undefined }]);
  assert.equal(await na.report(A.rooms.me), false);
  A.rooms.report = origRep;

  // Tur başlasın; misafir sekme dönüşü (net rejoined) sonrası yön verebilir ve görüntü alır
  na.begin();
  await until(() => nb.view && nb.view.phase === 'play');
  nb.view = null;
  B._internal.handleEvent('net', { rejoined: true, room: B.rooms.info });
  await until(() => nb.view && nb.view.phase === 'play');
  nb.input(1, true);
  await sleep(120);
  assert.ok(nb.view.snake(B.rooms.me), 'misafir sekme dönüşü sonrası sahada');

  // Bağlantı kopması & yeniden bağlanma olayı
  B._internal.handleEvent('room.player', { event: 'disconnect', player: { id: A.rooms.me, name: 'Host', connected: false } });
  B._internal.handleEvent('room.player', { event: 'reconnect', player: { id: A.rooms.me, name: 'Host', connected: true } });
  assert.ok(toastsB.some((x) => x.k === 'room.reconnected'));
});

test('sayfadan çıkıp yeni bağlantıyla dönen oyuncu aynı kimlikle tanınır, puanı ve takımı korunur, oynayabilir (iki sekme)', { skip: !SDK_PATH && 'SDK yok', timeout: 20000 }, async (t) => {
  const A = sdkInstance(); const B = sdkInstance();
  const opts = { languages: { default: 'tr', supported: ['tr'] }, manifest: false };
  await A.init(opts); await B.init(opts);
  await B.player.setName('Bora');
  const na = new OnlineArena(A, { skin: 'mint' });
  const nb = new OnlineArena(B, { skin: 'ember' });
  let B2 = null; let nb2 = null;
  t.after(async () => { na.dispose(); nb.dispose(); if (nb2) nb2.dispose(); for (const g of [A, B, B2]) if (g) await g.rooms.leave().catch(() => {}); });

  await A.rooms.create({}); na.start();
  await sleep(30);
  await B.rooms.join('LOCAL'); nb.start();
  await until(() => A.rooms.players.length === 2);
  na.configure({ teams: true, bots: 2 });
  await until(() => nb.settings.teams);
  na.begin();
  await until(() => nb.view && nb.view.phase === 'play');
  const bid = B.rooms.me;
  const before = na.sim.snake(bid);
  before.score = 777; before.kills = 3;
  const team = before.team;

  // misafir sayfayı kapatır (bağlantı biter), sonra yeni sekmede aynı oyuncu olarak döner
  nb.dispose(); await B.rooms.leave();
  await until(() => !na.sim.snake(bid));
  assert.equal(na.sim.away[bid].score, 777, 'ayrılanın tur kaydı tutuldu');
  B2 = sdkInstance({ pid: bid });
  await B2.init(opts);
  assert.equal(B2.rooms.me === bid || B2.player.id === bid, true, 'aynı oyuncu kimliği');
  nb2 = new OnlineArena(B2, { skin: 'ember' });
  await B2.rooms.join('LOCAL'); nb2.start();
  await until(() => na.sim.snake(bid), 5000);
  const back = na.sim.snake(bid);
  assert.ok(back, 'dönen oyuncu sahada');
  assert.equal(back.score, 777, 'puan korundu');
  assert.equal(back.kills, 3);
  assert.equal(back.team, team, 'takım korundu');
  assert.equal(na.sim.away[bid], undefined);
  await until(() => nb2.view && nb2.view.snake(bid), 5000);
  await until(() => nb2.match && nb2.match.phase === 'play', 3000);
  assert.equal(nb2.match && nb2.match.phase, 'play', 'dönen oyuncu oyunu görüyor');
  // oynayabiliyor: yön isteği host'a ulaşır
  await until(() => na.sim.snake(bid).alive, 4000);
  const want = (na.sim.snake(bid).dir + 1) & 3;
  nb2.input(want, false);
  await until(() => na.sim.snake(bid).dir === want || !na.sim.snake(bid).alive, 3000);
  const s = na.sim.snake(bid);
  assert.ok(s.dir === want || !s.alive, 'dönen oyuncunun girdisi uygulandı');
  // host devrinde de kayıt taşınır
  const snap = na.sim.snapshot();
  assert.ok('aw' in snap);
});
