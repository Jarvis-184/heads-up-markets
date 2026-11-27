import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const { parseMarket, validateIntent, wav, shorten } = createRequire(import.meta.url)('../server.cjs');
test('parseMarket accepts binary yes/no only', () => {
  const ok = parseMarket({ id: 5, question: 'Will X happen?', outcomes: '["Yes","No"]', outcomePrices: '["0.62","0.38"]', volume24hr: 1234.5, oneDayPriceChange: 0.03, endDate: '2026-12-09T23:59:00Z' });
  assert.equal(ok.yes, 0.62); assert.equal(ok.id, '5'); assert.equal(ok.end, '2026-12-09');
  assert.equal(parseMarket({ id: 6, question: 'q', outcomes: '["A","B"]', outcomePrices: '["0.5","0.5"]' }), null);
  assert.equal(parseMarket({ id: 7, question: 'q', outcomes: '["Yes","No"]', outcomePrices: '["x","y"]' }), null);
  assert.equal(parseMarket({ id: 8, question: 'q', outcomes: '["Yes","No"]', outcomePrices: '["0.5","0.5"]', closed: true }), null); });
test('parseMarket skips settled markets unless all', () => {
  const m = { id: 9, question: 'q', outcomes: '["Yes","No"]', outcomePrices: '["0.001","0.999"]' };
  assert.equal(parseMarket(m), null); assert.equal(parseMarket(m, { all: true }).yes, 0.001); });
test('validateIntent caps and checks', () => {
  assert.deepEqual(validateIntent({ action: 'bet', market_index: 1, side: 'YES', amount_usd: 20 }, 5, ['BTC']), { action: 'bet', market_index: 1, side: 'yes', amount_usd: 20 });
  assert.equal(validateIntent({ action: 'bet', market_index: 9, side: 'yes', amount_usd: 20 }, 5, ['BTC']).action, 'unknown');
  assert.equal(validateIntent({ action: 'bet', market_index: 1, side: 'yes', amount_usd: 5000 }, 5, ['BTC']).action, 'unknown');
  assert.equal(validateIntent({ action: 'bet', market_index: 1, side: 'yes', amount_usd: null }, 5, ['BTC']).action, 'unknown');
  assert.equal(validateIntent({ action: 'trade', coin: 'doge', side: 'long', amount_usd: 10 }, 5, ['BTC']).action, 'unknown');
  assert.deepEqual(validateIntent({ action: 'trade', coin: 'btc', side: 'short', amount_usd: 10 }, 5, ['BTC']), { action: 'trade', coin: 'BTC', side: 'short', amount_usd: 10 });
  assert.deepEqual(validateIntent({ action: 'show_portfolio' }, 5, []), { action: 'show_portfolio' }); assert.equal(validateIntent(null, 1, []).action, 'unknown'); });
test('wav header', () => { const w = wav(Buffer.alloc(100)); assert.equal(w.length, 144); assert.equal(w.toString('ascii', 0, 4), 'RIFF'); });
test('shorten', () => { assert.equal(shorten('abcdefghij', 5), 'abcd~'); });
