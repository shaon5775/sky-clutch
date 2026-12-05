import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { webcrypto } from 'node:crypto';

globalThis.crypto ||= webcrypto;

const source = await readFile(new URL('../functions/api/scores.js', import.meta.url), 'utf8');
const { onRequestGet, onRequestPost } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

class MemoryKV {
  values = new Map();

  async get(key) { return this.values.get(key) ?? null; }
  async put(key, value) { this.values.set(key, value); }
  async list({ prefix, cursor, limit }) {
    const keys = [...this.values.keys()].filter((key) => key.startsWith(prefix)).sort();
    const start = Number(cursor || 0);
    const page = keys.slice(start, start + limit).map((name) => ({ name }));
    const next = start + page.length;
    return { keys: page, list_complete: next >= keys.length, cursor: String(next) };
  }
}

function context(kv, request) { return { env: { SCORES: kv }, request }; }
function post(kv, body, ip = '192.0.2.1') {
  return onRequestPost(context(kv, new Request('https://example.test/api/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  })));
}

test('GET returns only the ten highest scores', async () => {
  const kv = new MemoryKV();
  for (let score = 0; score < 12; score++) {
    await kv.put(`score:${String(score).padStart(2, '0')}`, JSON.stringify({ tag: `TAG${score}`, score, at: score }));
  }

  const response = await onRequestGet(context(kv));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.scores.length, 10);
  assert.equal(data.scores[0].score, 11);
  assert.equal(data.scores.at(-1).score, 2);
});

test('POST accepts valid scores and rejects invalid tags or score ranges', async () => {
  const kv = new MemoryKV();
  const accepted = await post(kv, { tag: 'ABC123', score: 20000 });
  assert.equal(accepted.status, 201);
  assert.deepEqual((await accepted.json()).score, { tag: 'ABC123', score: 20000 });
  assert.equal((await post(kv, { tag: 'abC', score: 10 })).status, 400);
  assert.equal((await post(kv, { tag: 'AB', score: 10 })).status, 400);
  assert.equal((await post(kv, { tag: 'ABC', score: 0 })).status, 400);
  assert.equal((await post(kv, { tag: 'ABC', score: 20001 })).status, 400);
  assert.equal((await post(kv, { tag: 'ABC', score: 1.5 })).status, 400);
});

test('POST applies a per-IP rate limit', async () => {
  const kv = new MemoryKV();
  for (let i = 1; i <= 10; i++) assert.equal((await post(kv, { tag: 'ABC', score: i })).status, 201);
  assert.equal((await post(kv, { tag: 'ABC', score: 11 })).status, 429);
  assert.equal((await post(kv, { tag: 'ABC', score: 11 }, '192.0.2.2')).status, 201);
});