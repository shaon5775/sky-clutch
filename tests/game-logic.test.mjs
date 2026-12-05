import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { rankForScore } = require('../game-logic.js');

test('rankForScore accounts for higher scores and places ties after existing entries', () => {
  const board = [
    { tag: 'ACE', score: 900 },
    { tag: 'SKY1', score: 700 },
    { tag: 'BOT', score: 700 },
    { tag: 'ORB', score: 300 },
  ];

  assert.equal(rankForScore(800, board), 2);
  assert.equal(rankForScore(700, board), 4);
  assert.equal(rankForScore(200, board), 5);
});

test('rankForScore returns null outside the top ten or for invalid input', () => {
  const board = Array.from({ length: 10 }, (_, index) => ({ tag: `TAG${index}`, score: 1000 - index }));
  assert.equal(rankForScore(0, board), null);
  assert.equal(rankForScore(0, []), null);
  assert.equal(rankForScore(-1, board), null);
  assert.equal(rankForScore(20001, board), null);
  assert.equal(rankForScore(10.5, board), null);
  assert.equal(rankForScore(100, null), null);
});

test('rankForScore ignores malformed leaderboard entries', () => {
  assert.equal(rankForScore(100, [
    { tag: '<script>', score: 500 },
    { tag: 'BAD', score: '400' },
    { tag: 500, score: 300 },
    { tag: 'GOOD', score: 200 },
  ]), 2);
});