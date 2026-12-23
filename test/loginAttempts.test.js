import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const { createMemoryStore, createTracker, nextAttempt } = await import('#utils/loginAttempts');

test('locks a key after the attempt limit and clears the window', () => {
  const first = nextAttempt(null, 1_000, 500, 2);
  assert.equal(first.limited, false);
  assert.equal(first.count, 1);

  const second = nextAttempt({ count: first.count, last: first.last }, 1_200, 500, 2);
  assert.equal(second.limited, false);
  assert.equal(second.count, 2);

  const blocked = nextAttempt({ count: second.count, last: second.last }, 1_300, 500, 2);
  assert.equal(blocked.limited, true);
  assert.equal(blocked.remainingTime, 1);

  const fresh = nextAttempt({ count: second.count, last: second.last }, 2_000, 500, 2);
  assert.equal(fresh.limited, false);
  assert.equal(fresh.count, 1);
});

test('memory tracker shares one counter for the same key', async () => {
  const tracker = createTracker(createMemoryStore(), { windowMs: 5_000, maxAttempts: 2 });
  assert.equal((await tracker.hit('10.0.0.1 user@example.com')).count, 1);
  assert.equal((await tracker.hit('10.0.0.1 user@example.com')).count, 2);
  assert.equal((await tracker.hit('10.0.0.1 user@example.com')).limited, true);
  await tracker.clear('10.0.0.1 user@example.com');
  assert.equal((await tracker.hit('10.0.0.1 user@example.com')).count, 1);
});
