/*
 * Arayüz duman testi (tarayıcısız): oyunu küçük bir DOM'da açar; klasik kipte üç can harcar,
 * duraklatır, iki kişilik botlu arena turunu sonuna kadar oynatır, kostüm/başarım/skor/yardım/ayar
 * ekranlarını açar ve dili değiştirir. Çalışma zamanı hatası ve tuvale NaN gitmemeli.
 * Zaman hızlandırılır: her karede sahte saat 250 ms ilerler.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDocument, makeEvent } from './helpers/mini-dom.js';

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'game');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('menü, klasik, duraklatma, iki kişilik arena, ekranlar ve dil hatasız çalışır', { timeout: 120000 }, async () => {
  const errors = [];
  const doc = createDocument(fs.readFileSync(path.join(GAME, 'index.html'), 'utf8'));
  const store = new Map();
  let fake = 1000; const stepMs = 250; let stopped = false;
  const win = {
    YILAN_SDK: 'offline', document: doc, location: { search: '' }, devicePixelRatio: 1,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    matchMedia: () => ({ matches: true, addEventListener() {} }), addEventListener() {}, scrollTo() {},
    requestAnimationFrame: (f) => { if (!stopped) setTimeout(() => { fake += stepMs; f(fake); }, 4); },
  };
  Object.assign(globalThis, {
    window: win, document: doc, localStorage: win.localStorage, matchMedia: win.matchMedia, devicePixelRatio: 1,
    requestAnimationFrame: win.requestAnimationFrame, getComputedStyle: () => ({ getPropertyValue: () => '' }),
  });
  const realNow = performance.now.bind(performance);
  performance.now = () => fake;
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['tr-TR'], language: 'tr-TR' }, configurable: true });
  globalThis.location = win.location;
  globalThis.fetch = async (url) => { const f = path.join(GAME, String(url)); return fs.existsSync(f) ? { ok: true, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) } : { ok: false, json: async () => ({}) }; };
  const onErr = (e) => errors.push(e);
  process.on('unhandledRejection', onErr);
  const origError = console.error; console.error = (...a) => { errors.push(a.join(' ')); };
  const $ = (id) => doc.getElementById(id);
  const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(10); } return fn(); };
  try {
    await import(pathToFileURL(path.join(GAME, 'js', 'main.js')).href);
    await until(() => !$('app').hidden, 3000);
    assert.equal($('app').hidden, false, 'uygulama açıldı');
    assert.equal(doc.querySelector('[data-mode="classic"]').querySelector('b').textContent, 'Klasik', 'Türkçe metinler');
    assert.ok($('daily-desc').textContent.length > 5, 'günün kuralı yazıldı');

    // misafir adı
    $('name-input').value = 'Deneme';
    $('name-form').dispatchEvent(makeEvent('submit'));
    await sleep(20);
    assert.equal($('me-name').textContent, 'Deneme');

    // klasik: seviye seçimi, üç can (yılan duvara gider)
    doc.querySelector('[data-mode="classic"]').click();
    assert.equal($('screen-levels').hidden, false);
    assert.equal($('levels').children.length, 15);
    assert.ok($('levels').children[1].hasAttribute('disabled'), '2. seviye kilitli');
    $('levels').children[0].click();
    assert.equal($('screen-play').hidden, false, 'oyun ekranı');
    // ekran yön tuşu: yukarı dön (sonra duvara çarpar)
    await until(() => $('countdown').hidden);
    $('touch').querySelector('[data-dir="0"]').dispatchEvent(makeEvent('pointerdown'));
    await until(() => $('hud-title').textContent === 'Seviye 1');
    await until(() => !$('results').hidden, 60000);
    assert.equal($('res-title').textContent, 'Oyun bitti');
    assert.ok($('res-actions').children.length >= 2);
    const stage = $('stage').getContext('2d');
    assert.ok(stage.calls.count > 1000, 'tuvale çizildi');
    assert.equal(stage.calls.nan || 0, 0, 'tuvale NaN gitmedi');
    $('res-actions').children[$('res-actions').children.length - 1].click(); // Menü
    assert.equal($('screen-menu').hidden, false);

    // sonsuz: duraklat, devam, menüye dön
    doc.querySelector('[data-mode="endless"]').click();
    await until(() => $('countdown').hidden);
    $('btn-pause').click();
    assert.equal($('pause').hidden, false);
    $('pause-resume').click();
    assert.equal($('pause').hidden, true);
    $('btn-pause').click(); $('pause-quit').click();
    assert.equal($('screen-menu').hidden, false);

    // çevrim dışı SDK'da çevrim içi: uyarı, çökme yok
    doc.querySelector('[data-mode="online"]').click();
    await sleep(30);
    assert.ok($('toasts').children.length >= 1);

    // arena: iki kişi, takım, 2 dakika, botlar
    doc.querySelector('[data-mode="arena"]').click();
    const pick = (label) => { const b = $('arena-form').querySelectorAll('button').find((x) => x.textContent === label); assert.ok(b, label); b.click(); };
    pick('Takım'); pick('İki kişi'); pick('2 dk'); pick('Zor'); pick('5');
    assert.ok($('arena-form').textContent.includes('WASD'), 'iki kişi ipucu');
    $('arena-form').querySelectorAll('button').find((x) => x.textContent === 'Başla').click();
    assert.equal($('screen-play').hidden, false);
    await until(() => $('hud-board').children.length >= 5, 8000);
    assert.equal($('hud-board').hidden, false, 'arena sıralaması');
    await until(() => !$('results').hidden, 90000);
    assert.ok(/Takımın/.test($('res-title').textContent), $('res-title').textContent);
    assert.ok($('res-rank').children.length >= 8, 'takım satırı + 7 yılan');
    assert.equal(stage.calls.nan || 0, 0, 'arenada da NaN yok');
    $('res-actions').children[2].click();

    // ekranlar
    doc.querySelector('[data-go="skins"]').click();
    assert.equal($('skins').children.length, 15);
    assert.ok($('skins').querySelectorAll('.skin.locked').length >= 1, 'kilitli kostümler');
    $('skins').querySelectorAll('.skin')[2].click();
    assert.ok($('skins').querySelectorAll('.skin')[2].classList.contains('on'), 'kostüm seçildi');
    $('screen-skins').querySelector('[data-back]').click();
    doc.querySelector('[data-go="ach"]').click();
    assert.equal($('ach-list').children.length, 18);
    assert.ok($('ach-list').querySelectorAll('li.got').length >= 1, 'en az bir başarım (ilk lokma)');
    $('screen-ach').querySelector('[data-back]').click();
    doc.querySelector('[data-go="board"]').click();
    await sleep(30);
    assert.equal($('board-tabs').children.length, 5);
    assert.ok($('board-note').textContent.length > 5);
    $('screen-board').querySelector('[data-back]').click();
    doc.querySelector('[data-go="help"]').click();
    assert.ok($('help').children.length >= 6);
    $('screen-help').querySelector('[data-back]').click();
    $('btn-settings').click();
    $('settings-form').querySelectorAll('button').find((x) => x.textContent === 'Az').click();
    $('screen-settings').querySelector('[data-back]').click();

    // dil
    $('lang').value = 'en';
    $('lang').dispatchEvent(makeEvent('change'));
    await sleep(100);
    assert.equal(doc.querySelector('[data-mode="classic"]').querySelector('b').textContent, 'Classic');
    assert.equal(doc.title, 'Snake Arena · CaYaGame');

    // kayıt
    await sleep(400);
    const saved = JSON.parse(store.get('yilan:offline'));
    const prof = saved['save:profile'];
    assert.ok(prof && prof.stats.games >= 2, 'profil kaydı');
    assert.equal(prof.settings.fx, 'low');
    assert.equal(prof.settings.teams, true);
    assert.ok(prof.ach['first-food'] || prof.stats.foods === 0);
  } finally {
    stopped = true; await sleep(30); process.off('unhandledRejection', onErr); console.error = origError; performance.now = realNow;
  }
  assert.deepEqual(errors.map(String), []);
});
