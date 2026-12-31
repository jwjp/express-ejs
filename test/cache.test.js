import test from 'node:test';
import assert from 'node:assert/strict';

const { createCache, createMemoryStore } = await import('#utils/cache');

test('a cached result is reused until its group is forgotten', async () => {
  const cache = createCache(createMemoryStore());
  let loads = 0;
  const load = async () => ({ loads: ++loads });

  assert.deepEqual(await cache.remember('posts', 'list', load), { loads: 1 });
  assert.deepEqual(await cache.remember('posts', 'list', load), { loads: 1 });
  await cache.forget('users');
  assert.deepEqual(await cache.remember('posts', 'list', load), { loads: 1 });
  await cache.forget('posts');
  assert.deepEqual(await cache.remember('posts', 'list', load), { loads: 2 });
});

test('a slow query cannot bring back a result from before a change', async () => {
  const cache = createCache(createMemoryStore());
  let finish;
  const slow = cache.remember('posts', 'list', () => new Promise((resolve) => { finish = resolve; }));
  await new Promise((resolve) => setImmediate(resolve));
  await cache.forget('posts');
  finish('old');
  assert.equal(await slow, 'old');
  assert.equal(await cache.remember('posts', 'list', async () => 'new'), 'new');
});

test('entries expire and the memory store stays small', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const store = createMemoryStore();
  await store.set('first', '1', 30);
  t.mock.timers.tick(29_000);
  assert.equal(await store.get('first'), '1');
  t.mock.timers.tick(1_000);
  assert.equal(await store.get('first'), null);

  for (let i = 0; i <= 500; i++) {
    await store.set(`key${i}`, '1', 30);
  }
  assert.equal(await store.get('key0'), null);
  assert.equal(await store.get('key500'), '1');
});

test('without a store every call loads', async () => {
  const cache = createCache(null);
  let loads = 0;
  await cache.remember('posts', 'list', async () => ++loads);
  await cache.remember('posts', 'list', async () => ++loads);
  await cache.forget('posts');
  assert.equal(loads, 2);
});
