import { waitForEvenAppBridge, StartUpPageCreateResult, OsEventTypeList, AudioInputSource } from '@evenrealities/even_hub_sdk';
import * as L from './logic.js';

const API = new URLSearchParams(location.search).get('api') || (typeof __API__ === 'string' && __API__) || location.origin;
const DEMO_PCM = new URLSearchParams(location.search).get('demo_pcm');
const W = 576;
let bridge, created = false, screen = null, lastNav = 0;
let acct = L.fresh(), mk = [], pf = [], lastErr = '';

// ---------- data ----------
async function api(p, opt) {
  const r = await fetch(API + p, opt); const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
}
async function loadMarkets() { try { mk = await api('/api/markets'); lastErr = ''; } catch (e) { lastErr = 'Markets: ' + e.message; } }
async function loadPerps() { try { pf = await api('/api/perps'); lastErr = ''; } catch (e) { lastErr = 'Perps: ' + e.message; } }
async function save() {
  const s = JSON.stringify(acct);
  try { await bridge.setLocalStorage('hu_paper', s); } catch (e) { /* fall through */ }
  try { localStorage.setItem('hu_paper', s); } catch (e) { /* no web storage */ }
}
async function load() {
  let s = '';
  try { s = await bridge.getLocalStorage('hu_paper'); } catch (e) { /* none */ }
  if (!s) { try { s = localStorage.getItem('hu_paper') || ''; } catch (e) { /* none */ } }
  try { acct = L.sanitize(s ? JSON.parse(s) : null); } catch (e) { acct = L.fresh(); }
}
async function liveMarks() {            // live prices for everything we hold
  const pmYes = {}, perpPx = {};
  const ids = acct.pos.filter((p) => p.t === 'pm').map((p) => p.id);
  if (ids.length) { try { (await api('/api/quotes?ids=' + ids.join(','))).forEach((q) => { pmYes[q.id] = q.yes; }); } catch (e) { lastErr = 'Quotes: ' + e.message; } }
  if (acct.pos.some((p) => p.t === 'perp')) { await loadPerps(); pf.forEach((q) => { perpPx[q.coin] = q.px; }); }
  return { pmYes, perpPx };
}

// ---------- drawing ----------
const A = (s) => String(s).replace(/[^\x20-\x7e\n]/g, '');
let cid = 0;
function build({ title, body, items }) {
  const text = [{ xPosition: 0, yPosition: 0, width: W, height: 36, containerID: 1, containerName: 'title', content: A(title), isEventCapture: 0, zOrderIndex: 1 }];
  const out = { containerTotalNum: 2, textObject: text, listObject: [] };
  if (items) {
    const bodyH = body ? Math.min(122, 27 * String(body).split('\n').length + 8) : 0;
    if (body) { text.push({ xPosition: 0, yPosition: 38, width: W, height: bodyH, containerID: 2, containerName: 'body', content: A(body), isEventCapture: 0, zOrderIndex: 2 }); out.containerTotalNum = 3; }
    out.listObject.push({ xPosition: 0, yPosition: 40 + bodyH, width: W, height: 288 - 40 - bodyH, containerID: 5, containerName: 'menu', zOrderIndex: 3, isEventCapture: 1,
      itemContainer: { itemCount: items.length, itemWidth: 0, isItemSelectBorderEn: 1, itemName: items.map((s) => A(s).slice(0, 60)) } });
  } else {
    text.push({ xPosition: 0, yPosition: 38, width: W, height: 250, containerID: 2, containerName: 'body', content: A(body || ''), isEventCapture: 1, zOrderIndex: 2 });
  }
  return out;
}
async function show(name, spec, onPick, onBack) {
  screen = { name, onPick, onBack, n: spec.items ? spec.items.length : 0 };
  lastNav = Date.now();
  const page = build(spec);
  if (!created) { const r = await bridge.createStartUpPageContainer(page); created = r === StartUpPageCreateResult.success || r === 0; if (!created) console.warn('create failed', r); }
  else await bridge.rebuildPageContainer(page);
}
const footer = () => (lastErr ? '\n! ' + lastErr : '');

// ---------- screens ----------
function home() {
  const e = L.equity(acct, {}, {}).equity;
  return show('home', { title: 'HEADS UP MARKETS  paper ' + L.fmtUsd(e), body: 'Tap = open   Swipe = move   Double tap = back', items: ['Markets (Polymarket)', 'Perps (Hyperliquid)', 'My paper positions', 'Voice command'] },
    (i) => [marketsList, perpsList, portfolio, voiceScreen][i](), () => {});
}
async function marketsList() {
  await show('wait', { title: 'MARKETS', body: 'Loading Polymarket...' });
  await loadMarkets();
  if (!mk.length) return show('err', { title: 'MARKETS', body: 'No data. ' + lastErr + '\nDouble tap = back' }, null, home);
  const items = mk.map((m) => `${String(Math.round(m.yes * 100)).padStart(2)}% ${L.fmtPct(m.chg).padStart(6)} ${m.label}`).slice(0, 11); items.push('<- Back');
  return show('markets', { title: 'POLYMARKET  YES% / 24h', items }, (i) => (i >= mk.length || i >= 11 ? home() : marketDetail(i)), home);
}
function marketDetail(i) {
  const m = mk[i];
  const body = L.wrap(m.q, 64).slice(0, 3).join('\n') + `\nYES ${L.cents(m.yes)}  NO ${L.cents(1 - m.yes)}  24h ${L.fmtPct(m.chg)}\nVol24h $${m.vol24.toLocaleString('en-US')}  ends ${m.end}`;
  return show('mdetail', { title: 'MARKET', body, items: ['Paper bet YES $10', 'Paper bet NO $10', '<- Back'] },
    (k) => (k === 2 ? marketsList() : confirmBet(i, k === 0 ? 'yes' : 'no', 10)), marketsList);
}
function confirmBet(i, side, usd) {
  const m = mk[i], price = L.sidePrice(side, m.yes), win = usd / price - usd;
  const body = `${L.wrap(m.q, 64).slice(0, 2).join('\n')}\nBuy ${side.toUpperCase()} $${usd} @ ${L.cents(price)}\nPays $${(usd / price).toFixed(2)} if ${side.toUpperCase()} (+$${win.toFixed(2)}). PAPER money only.`;
  return show('cbet', { title: 'CONFIRM PAPER BET', body, items: ['Confirm', 'Cancel'] }, async (k) => {
    if (k !== 0) return marketDetail(i);
    const r = L.openBet(acct, m, side, usd);
    if (r.err) return show('res', { title: 'NOT PLACED', body: r.err + '\nDouble tap = back' }, null, marketsList);
    acct = r.acct; await save();
    return show('res', { title: 'BET PLACED (PAPER)', body: `${side.toUpperCase()} $${usd} @ ${L.cents(r.pos.entry)}\n${m.label}\nCash left ${L.fmtUsd(acct.cash)}\nTap = positions, double tap = markets` }, portfolio, marketsList);
  }, () => marketDetail(i));
}
async function perpsList() {
  await show('wait', { title: 'PERPS', body: 'Loading Hyperliquid...' });
  await loadPerps();
  if (!pf.length) return show('err', { title: 'PERPS', body: 'No data. ' + lastErr + '\nDouble tap = back' }, null, home);
  const items = pf.map((q) => `${q.coin.padEnd(5)} ${L.fmtPx(q.px).padStart(8)} ${L.fmtPct(q.chg).padStart(7)} fund ${(q.funding * 100).toFixed(4)}%`); items.push('<- Back');
  return show('perps', { title: 'HYPERLIQUID  price / 24h (read-only)', items }, (i) => (i >= pf.length ? home() : perpDetail(i)), home);
}
function perpDetail(i) {
  const q = pf[i];
  return show('pdetail', { title: q.coin + ' PERP', body: `Price ${L.fmtPx(q.px)}   24h ${L.fmtPct(q.chg)}\nFunding ${(q.funding * 100).toFixed(4)}% per hour\nPaper trade, 1x, no leverage, no real orders.`, items: ['Paper LONG $100', 'Paper SHORT $100', '<- Back'] },
    (k) => (k === 2 ? perpsList() : confirmTrade(i, k === 0 ? 'long' : 'short', 100)), perpsList);
}
function confirmTrade(i, side, usd) {
  const q = pf[i];
  return show('ctrade', { title: 'CONFIRM PAPER TRADE', body: `${side.toUpperCase()} ${q.coin} $${usd} @ ${L.fmtPx(q.px)}  (1x)\nPAPER money only, no real order is sent.`, items: ['Confirm', 'Cancel'] }, async (k) => {
    if (k !== 0) return perpDetail(i);
    const r = L.openPerp(acct, q, side, usd);
    if (r.err) return show('res', { title: 'NOT PLACED', body: r.err + '\nDouble tap = back' }, null, perpsList);
    acct = r.acct; await save();
    return show('res', { title: 'TRADE PLACED (PAPER)', body: `${side.toUpperCase()} ${q.coin} $${usd} @ ${L.fmtPx(q.px)}\nCash left ${L.fmtUsd(acct.cash)}\nTap = positions, double tap = perps` }, portfolio, perpsList);
  }, () => perpDetail(i));
}
async function portfolio() {
  await show('wait', { title: 'POSITIONS', body: 'Marking to live prices...' });
  const live = await liveMarks(), e = L.equity(acct, live.pmYes, live.perpPx);
  const items = acct.pos.slice(0, 6).map((p) => {
    const v = L.value(p, live.pmYes, live.perpPx), pnl = v === null ? 'n/a' : L.fmtSigned(v - p.usd);
    return p.t === 'pm' ? `Close ${p.side.toUpperCase()} ${L.clip(p.label, 28)} ${pnl}` : `Close ${p.side.toUpperCase()} ${p.coin} ${pnl}`;
  });
  items.push('Refresh'); items.push('<- Back');
  const body = `Equity ${L.fmtUsd(e.equity)}  (start ${L.fmtUsd(L.START_CASH)})  PnL ${L.fmtSigned(e.equity - L.START_CASH)}\nCash ${L.fmtUsd(acct.cash)}  open ${acct.pos.length}${e.unknown ? '  (' + e.unknown + ' unpriced)' : ''}${footer()}`;
  return show('pf', { title: 'MY PAPER POSITIONS', body, items }, (i) => {
    const n = Math.min(acct.pos.length, 6);
    if (i < n) return confirmClose(acct.pos[i].k, live);
    return i === n ? portfolio() : home();
  }, home);
}
function confirmClose(key, live) {
  const p = acct.pos.find((x) => x.k === key); if (!p) return portfolio();
  const v = L.value(p, live.pmYes, live.perpPx);
  if (v === null) return show('res', { title: 'NO LIVE PRICE', body: 'Cannot price this position right now.\nDouble tap = back' }, null, portfolio);
  return show('cclose', { title: 'CLOSE POSITION (PAPER)', body: `${p.t === 'pm' ? p.side.toUpperCase() + ' ' + p.label : p.side.toUpperCase() + ' ' + p.coin}\nPut in $${p.usd.toFixed(2)}, worth $${v.toFixed(2)} now (${L.fmtSigned(v - p.usd)})`, items: ['Confirm close', 'Cancel'] }, async (k) => {
    if (k !== 0) return portfolio();
    const r = L.close(acct, key, live.pmYes, live.perpPx);
    if (r.err) return show('res', { title: 'NOT CLOSED', body: r.err }, null, portfolio);
    acct = r.acct; await save();
    return show('res', { title: 'CLOSED (PAPER)', body: `Result ${L.fmtSigned(r.pnl)}\nCash ${L.fmtUsd(acct.cash)}\nTap = positions` }, portfolio, portfolio);
  }, portfolio);
}

// ---------- voice ----------
let rec = null;
async function voiceScreen() {
  if (!mk.length) await loadMarkets();
  return show('voice', { title: 'VOICE COMMAND', body: 'Tap, then speak for 5 seconds:\n"bet yes 20 on <market>"  "short bitcoin 50"\n"show my positions"\nPaper money only, max $100 per order.', items: ['Tap to talk (5s)', '<- Back'] },
    (i) => (i === 0 ? listen() : home()), home);
}
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
async function listen() {
  rec = { chunks: [], len: 0 };
  await show('rec', { title: 'LISTENING...', body: 'Speak now (5 seconds)' });
  if (DEMO_PCM) {        // demo/test mode (?demo_pcm=URL): replay a recorded command instead of the mic
    try { const b = new Uint8Array(await (await fetch(DEMO_PCM)).arrayBuffer()); rec.chunks.push(b); rec.len = b.length; } catch (e) { /* handled below */ }
    await new Promise((r) => setTimeout(r, 1500));
  } else {
    try { await bridge.audioControl(true, AudioInputSource.Glasses); } catch (e) { rec = null; return show('res', { title: 'MIC ERROR', body: String(e.message || e) }, null, voiceScreen); }
    await new Promise((r) => setTimeout(r, 5000));
    try { await bridge.audioControl(false); } catch (e) { /* ignore */ }
  }
  const chunks = rec.chunks, len = rec.len; rec = null;
  if (len < 16000) return show('res', { title: 'NO AUDIO', body: 'Heard nothing. Tap = try again' }, voiceScreen, voiceScreen);
  const pcm = new Uint8Array(len); let o = 0; chunks.forEach((c) => { pcm.set(c, o); o += c.length; });
  await show('wait', { title: 'THINKING...', body: 'Understanding your command' });
  let r; try { r = await api('/api/voice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pcm_b64: b64(pcm), markets: mk.map((m) => m.q.slice(0, 70)) }) }); }
  catch (e) { return show('res', { title: 'VOICE ERROR', body: String(e.message).slice(0, 100) + '\nTap = back' }, voiceScreen, voiceScreen); }
  return route(r);
}
async function route(r) {
  const it = r.intent || { action: 'unknown' };
  if (it.action === 'show_portfolio') return portfolio();
  if (it.action === 'show_markets') return marketsList();
  if (it.action === 'show_perps') return perpsList();
  if (it.action === 'bet' && mk[it.market_index]) return confirmBet(it.market_index, it.side, it.amount_usd);   // always asks to confirm
  if (it.action === 'trade') {
    await loadPerps(); const i = pf.findIndex((q) => q.coin === it.coin);
    if (i >= 0) return confirmTrade(i, it.side, it.amount_usd);
  }
  return show('res', { title: 'NOT UNDERSTOOD', body: `Heard: "${r.heard || '...'}"\nTry: "bet yes 20 on <market>" or "long bitcoin 50"\nTap = try again` }, voiceScreen, voiceScreen);
}

// ---------- input ----------
function onEvent(ev) {
  if (ev.audioEvent && rec) { const a = ev.audioEvent.audioPcm; if (a && a.length) { rec.chunks.push(Uint8Array.from(a)); rec.len += a.length; } return; }
  if (Date.now() - lastNav < 350 || !screen) return;                      // ignore the bounce right after a redraw
  const t = ev.listEvent || ev.textEvent || ev.sysEvent; if (!t) return;
  const et = t.eventType;
  if (et === OsEventTypeList.DOUBLE_CLICK_EVENT) { if (screen.onBack) { const f = screen.onBack; f(); } return; }
  if (et !== undefined && et !== null && et !== OsEventTypeList.CLICK_EVENT) return;
  if (ev.sysEvent && !ev.listEvent && !ev.textEvent && screen.n) return;  // list screens only act on list events
  const idx = ev.listEvent ? (ev.listEvent.currentSelectItemIndex || 0) : 0;
  if (screen.onPick) { const f = screen.onPick; f(idx); }
}

(async () => {
  bridge = await waitForEvenAppBridge();
  await load();
  bridge.onEvenHubEvent((ev) => { try { onEvent(ev); } catch (e) { console.error('event error', e); } });
  loadMarkets();      // warm up
  await home();
})().catch((e) => console.error('fatal', e));
