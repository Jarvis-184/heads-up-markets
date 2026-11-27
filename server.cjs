// Heads Up Markets backend: read-only proxy for Polymarket + Hyperliquid, plus voice intent via Gemini.
// No wallet, no keys, no funds. Paper trading lives on the phone, not here.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = +(process.env.PORT || 8080);
const GEM = process.env.GEM_GATEWAY || '';   // optional Gemini-compatible gateway URL; otherwise set GEMINI_KEY
const GEM_KEY = process.env.GEMINI_KEY || '';       // local testing only
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
const COINS = ['BTC', 'ETH', 'SOL', 'HYPE'];
const DIST = path.join(__dirname, 'dist');

const cache = new Map();
async function cached(key, ttl, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  try { const v = await fn(); cache.set(key, { t: Date.now(), v }); return v; }
  catch (e) { if (c) return c.v; throw e; }
}
async function getJSON(url, opt) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'heads-up-markets' } }, opt));
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url.split('?')[0]);
  return r.json();
}
const ascii = (s) => String(s || '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
function shorten(q, n) { q = ascii(q); return q.length <= n ? q : q.slice(0, n - 1).trimEnd() + '~'; }

function parseMarket(m, opts) {
  opts = opts || {};
  let outs, prices;
  try { outs = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : m.outcomes; prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : m.outcomePrices; } catch (e) { return null; }
  if (!Array.isArray(outs) || outs.length !== 2 || outs[0] !== 'Yes' || outs[1] !== 'No') return null;
  const yes = Number(prices && prices[0]);
  if (!(yes >= 0 && yes <= 1)) return null;
  if (!opts.all && !(yes >= 0.04 && yes <= 0.96)) return null;   // skip settled or near-certain markets
  if (m.closed || m.active === false) return null;
  return { id: String(m.id), q: ascii(m.question), label: shorten(m.question, 34), yes: Math.round(yes * 1000) / 1000,
    chg: Number.isFinite(Number(m.oneDayPriceChange)) ? Math.round(Number(m.oneDayPriceChange) * 1000) / 1000 : 0,
    vol24: Math.round(Number(m.volume24hr) || 0), end: m.endDate ? String(m.endDate).slice(0, 10) : '' };
}
async function markets() {
  return cached('markets', 30000, async () => {
    const raw = await getJSON('https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=60');
    return raw.map((m) => parseMarket(m)).filter(Boolean).slice(0, 12);
  });
}
async function quotes(ids) {
  ids = ids.filter((x) => /^\d{1,12}$/.test(x)).slice(0, 20);
  if (!ids.length) return [];
  return cached('q:' + ids.join(','), 20000, async () => {
    const raw = await getJSON('https://gamma-api.polymarket.com/markets?' + ids.map((i) => 'id=' + i).join('&'));
    return raw.map((m) => parseMarket(m, { all: true })).filter(Boolean);   // held positions need a price even if near 0 or 1
  });
}
async function perps() {
  return cached('perps', 15000, async () => {
    const [meta, ctxs] = await getJSON('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) });
    const out = [];
    for (const c of COINS) {
      const i = meta.universe.findIndex((u) => u.name === c); if (i < 0) continue;
      const x = ctxs[i]; const px = Number(x.markPx), prev = Number(x.prevDayPx);
      if (!(px > 0)) continue;
      out.push({ coin: c, px, chg: prev > 0 ? Math.round((px / prev - 1) * 10000) / 10000 : 0, funding: Number(x.funding) || 0 });
    }
    return out;
  });
}

// ---- voice: 16 kHz s16le PCM -> Gemini -> a validated paper-trade intent ----
function wav(pcm) {
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]);
}
function validateIntent(o, nMarkets, coins) {
  const bad = { action: 'unknown' };
  if (!o || typeof o !== 'object') return bad;
  const a = String(o.action || '');
  if (a === 'show_portfolio' || a === 'show_markets' || a === 'show_perps') return { action: a };
  const amt = Math.round(Number(o.amount_usd));
  if (!(amt >= 1 && amt <= 100)) return bad;                                // paper cap $100 per order
  if (a === 'bet') {
    const i = Number(o.market_index), s = String(o.side || '').toLowerCase();
    if (!Number.isInteger(i) || i < 0 || i >= nMarkets || (s !== 'yes' && s !== 'no')) return bad;
    return { action: 'bet', market_index: i, side: s, amount_usd: amt };
  }
  if (a === 'trade') {
    const c = String(o.coin || '').toUpperCase(), s = String(o.side || '').toLowerCase();
    if (!coins.includes(c) || (s !== 'long' && s !== 'short')) return bad;
    return { action: 'trade', coin: c, side: s, amount_usd: amt };
  }
  return bad;
}
async function gemini(body) {
  let last;
  for (const m of MODELS) {
    try {
      const url = GEM ? `${GEM}/v1beta/models/${m}:generateContent` : GEM_KEY ? `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEM_KEY}` : '';
      if (!url) throw new Error('voice backend not configured');
      return await getJSON(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
    } catch (e) { last = e; }
  }
  throw last;
}
async function voice(b) {
  const pcm = Buffer.from(String(b.pcm_b64 || ''), 'base64');
  if (pcm.length < 16000 || pcm.length > 16000 * 2 * 12) throw new Error('audio length out of range');
  const mk = (Array.isArray(b.markets) ? b.markets : []).slice(0, 12).map((x, i) => `${i}: ${ascii(x).slice(0, 60)}`);
  const prompt = `You turn a short spoken command into JSON for a PAPER (fake money) trading app on smart glasses.
Prediction markets (index: question):\n${mk.join('\n')}\nPerp coins: ${COINS.join(', ')}.
Return ONLY JSON: {"heard":"<what was said, max 80 chars>","action":"bet|trade|show_portfolio|show_markets|show_perps|unknown","market_index":<int or null>,"side":"yes|no|long|short|null","coin":"<coin or null>","amount_usd":<number or null>}.
Use "bet" for a prediction market, "trade" for a perp coin. If unclear or the audio has no speech, action is "unknown". Never guess an amount: if none was said, use null.`;
  const d = await gemini({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/wav', data: wav(pcm).toString('base64') } }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } });
  const txt = d && d.candidates && d.candidates[0] && d.candidates[0].content.parts[0].text;
  let o; try { o = JSON.parse(txt); } catch (e) { return { heard: '', intent: { action: 'unknown' } }; }
  return { heard: ascii(o.heard).slice(0, 80), intent: validateIntent(o, mk.length, COINS) };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
function send(res, code, obj) { const b = typeof obj === 'string' ? obj : JSON.stringify(obj); res.writeHead(code, { 'content-type': typeof obj === 'string' ? 'text/plain' : 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' }); res.end(b); }
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (u.pathname === '/health') return send(res, 200, { ok: true, voice: !!(GEM || GEM_KEY) });
    if (u.pathname === '/api/markets') return send(res, 200, await markets());
    if (u.pathname === '/api/quotes') return send(res, 200, await quotes((u.searchParams.get('ids') || '').split(',')));
    if (u.pathname === '/api/perps') return send(res, 200, await perps());
    if (u.pathname === '/api/voice' && req.method === 'POST') {
      let s = ''; for await (const c of req) { s += c; if (s.length > 700000) return send(res, 413, { error: 'too large' }); }
      return send(res, 200, await voice(JSON.parse(s)));
    }
    let f = u.pathname === '/' ? '/index.html' : u.pathname;
    const p = path.normalize(path.join(DIST, f));
    if (!p.startsWith(DIST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) return send(res, 404, 'not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(p).pipe(res);
  } catch (e) { send(res, 502, { error: String(e.message).slice(0, 120) }); }
});
if (require.main === module) server.listen(PORT, () => console.log('heads-up-markets on ' + PORT));
module.exports = { parseMarket, validateIntent, wav, shorten, ascii };
