// Oyun kolu izin politikasıyla engellenirse (SecurityError) yoklama çökmemeli ve bir daha denenmemeli.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Controls } from '../game/js/input.js';

test('getGamepads SecurityError fırlatırsa oyun kolu yoklaması kapanır, hata fırlatılmaz', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let calls = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads() { calls++; throw new DOMException('blocked', 'SecurityError'); } } });
  try {
    const c = new Controls({});
    c.active = true;
    assert.doesNotThrow(() => c.pollPads());
    assert.equal(calls, 1);
    assert.doesNotThrow(() => c.pollPads());
    assert.equal(calls, 1, 'ilk hatadan sonra bir daha yoklanmamalı');
    assert.equal(c.padsBlocked, true);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc); else delete globalThis.navigator;
  }
});

test('getGamepads çalışıyorsa oyun kolu okunmaya devam eder', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let calls = 0; const dirs = [];
  const gp = { index: 0, connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 15 })) };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads() { calls++; return [gp]; } } });
  try {
    const c = new Controls({ onDir: (p, d) => dirs.push(d) });
    c.active = true;
    c.pollPads(); c.pollPads();
    assert.equal(calls, 2);
    assert.deepEqual(dirs, [1]);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc); else delete globalThis.navigator;
  }
});
