/*
 * cayagame.json: game.cayadev.com denetleyicisi (varsa) ve oyunun kendi tutarlılık denetimleri.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAll } from '../tools/validate.js';

test('cayagame.json geçerli: hata ve uyarı yok', async () => {
  const r = await validateAll();
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});
