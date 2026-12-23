import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedPublic, clearPublicCache } from '../src/utils/publicCache.js';

test('returns stale public data immediately while a slow refresh runs', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    let calls = 0;
    assert.equal(await cachedPublic('test', async () => { calls++; return 'first'; }), 'first');
    now += 5 * 60_000 + 1;
    let finishRefresh;
    const refreshed = new Promise((resolve) => { finishRefresh = resolve; });
    assert.equal(await cachedPublic('test', async () => { calls++; return refreshed; }), 'first');
    assert.equal(await cachedPublic('test', async () => { calls++; return 'wrong'; }), 'first');
    assert.equal(calls, 2);
    finishRefresh('second');
    await new Promise(setImmediate);
    assert.equal(await cachedPublic('test', async () => 'wrong'), 'second');
  } finally {
    Date.now = realNow;
    clearPublicCache();
  }
});

test('invalidating a cache prevents an old refresh from restoring deleted data', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    await cachedPublic('test', async () => 'old');
    now += 5 * 60_000 + 1;
    let finishRefresh;
    const refreshed = new Promise((resolve) => { finishRefresh = resolve; });
    assert.equal(await cachedPublic('test', () => refreshed), 'old');
    clearPublicCache('test');
    assert.equal(await cachedPublic('test', async () => 'new'), 'new');
    finishRefresh('outdated');
    await new Promise(setImmediate);
    assert.equal(await cachedPublic('test', async () => 'wrong'), 'new');
  } finally {
    Date.now = realNow;
    clearPublicCache();
  }
});
