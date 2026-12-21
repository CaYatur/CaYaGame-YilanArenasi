/*
 * Gerçek CaYaGame SDK'sını Node'da çalıştırır: SDK'nın tek başına kipi, aynı süreçteki örnekler arasında
 * BroadcastChannel ile oda kurar. Her örnek ayrı bir vm bağlamındadır (ayrı "sekme").
 * SDK dosyası: CAYAGAME_SDK ortam değişkeni ya da bu deponun yanındaki GameCaYaDev-System klonu.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const candidates = [process.env.CAYAGAME_SDK, path.join(here, '..', '..', 'game', 'vendor', 'cayagame.js'), ...['GameCaYaDev-System', 'gamecayadev-system'].map((d) => path.join(here, '..', '..', '..', d, 'public', 'sdk', 'v1', 'cayagame.js'))].filter(Boolean);
export const SDK_PATH = candidates.find((p) => fs.existsSync(p)) || null;

/** pid: aynı oyuncunun yeni bir sekmede (yeni bağlantı) dönüşünü denemek için oturum kimliği. */
export function sdkInstance({ pid = null } = {}) {
  const code = fs.readFileSync(SDK_PATH, 'utf8');
  const sandbox = {
    module: { exports: {} }, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Intl, URLSearchParams,
    BroadcastChannel, fetch, navigator: { languages: ['tr'], language: 'tr' }, Date, Math, JSON, Object, Array, String, Number, Error,
  };
  if (pid) sandbox.sessionStorage = { getItem: () => pid, setItem() {}, removeItem() {} };
  vm.runInNewContext(code, sandbox, { filename: 'cayagame.js' });
  return sandbox.module.exports;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 3000, every = 20) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(every); }
  return fn();
}
