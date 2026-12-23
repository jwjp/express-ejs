import test from 'node:test';
import assert from 'node:assert/strict';
import safeLocalPath from '../utils/safeRedirect.js';

test('allows a local path', () => {
  assert.equal(safeLocalPath('/posts/1'), '/posts/1');
  assert.equal(safeLocalPath('/login?error=unauthorized'), '/login?error=unauthorized');
});

test('rejects off-site targets', () => {
  assert.equal(safeLocalPath('https://evil.example/phish'), '/');
  assert.equal(safeLocalPath('//evil.example'), '/');
  assert.equal(safeLocalPath('/\\evil.example'), '/');
  assert.equal(safeLocalPath('/\t/evil.example'), '/');
  assert.equal(safeLocalPath('posts'), '/');
  assert.equal(safeLocalPath(null), '/');
});
