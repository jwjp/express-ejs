import test from 'node:test';
import assert from 'node:assert/strict';
import accepts from 'accepts';
import { wantsJson } from '../utils/negotiate.js';

const request = (accept) => {
  const req = { headers: {} };
  if (accept !== undefined) {
    req.headers.accept = accept;
  }
  req.accepts = (types) => accepts(req).types(types);
  return req;
};

test('browsers that also accept */* still get HTML', () => {
  const browser = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  assert.equal(wantsJson(request(browser)), false);
});

test('API clients get JSON', () => {
  assert.equal(wantsJson(request('application/json')), true);
  assert.equal(wantsJson(request('*/*')), true);
  assert.equal(wantsJson(request(undefined)), true);
});
