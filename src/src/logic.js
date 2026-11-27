// Pure paper-trading logic (no UI, no network). Shared by the app and the tests.
export const START_CASH = 1000;
export const MAX_ORDER = 100;
export const fresh = () => ({ cash: START_CASH, pos: [], n: 0 });

export function sanitize(a) {
  if (!a || typeof a.cash !== 'number' || !Array.isArray(a.pos)) return fresh();
  return { cash: a.cash, pos: a.pos.filter((p) => p && (p.t === 'pm' || p.t === 'perp')).slice(0, 20), n: a.n || 0 };
}
export function sidePrice(side, yes) { return side === 'yes' ? yes : 1 - yes; }

export function openBet(acct, m, side, usd) {
  const price = sidePrice(side, m.yes);
  if (!(usd >= 1 && usd <= MAX_ORDER)) return { err: 'Order must be $1 to $' + MAX_ORDER };
  if (usd > acct.cash) return { err: 'Not enough paper cash' };
  if (!(price >= 0.02 && price <= 0.98)) return { err: 'Price too extreme to bet' };
  const p = { t: 'pm', k: 'p' + (acct.n + 1), id: m.id, label: m.label, side, entry: price, usd, shares: usd / price };
  return { acct: { cash: acct.cash - usd, pos: acct.pos.concat([p]), n: acct.n + 1 }, pos: p };
}
export function openPerp(acct, q, side, usd) {
  if (!(usd >= 1 && usd <= MAX_ORDER)) return { err: 'Order must be $1 to $' + MAX_ORDER };
  if (usd > acct.cash) return { err: 'Not enough paper cash' };
  const p = { t: 'perp', k: 'p' + (acct.n + 1), coin: q.coin, side, entry: q.px, usd };
  return { acct: { cash: acct.cash - usd, pos: acct.pos.concat([p]), n: acct.n + 1 }, pos: p };
}
// current value of one position given live data: pm quotes {id: yes}, perp px {coin: px}
export function value(p, pmYes, perpPx) {
  if (p.t === 'pm') {
    const y = pmYes[p.id]; if (typeof y !== 'number') return null;
    return p.shares * sidePrice(p.side, y);
  }
  const px = perpPx[p.coin]; if (typeof px !== 'number') return null;
  const dir = p.side === 'long' ? 1 : -1;
  return Math.max(0, p.usd * (1 + dir * (px / p.entry - 1)));   // 1x, cannot lose more than the margin
}
export function close(acct, key, pmYes, perpPx) {
  const p = acct.pos.find((x) => x.k === key); if (!p) return { err: 'Position not found' };
  const v = value(p, pmYes, perpPx); if (v === null) return { err: 'No live price yet' };
  return { acct: { cash: acct.cash + v, pos: acct.pos.filter((x) => x.k !== key), n: acct.n }, pnl: v - p.usd, value: v };
}
export function equity(acct, pmYes, perpPx) {
  let e = acct.cash, unknown = 0;
  for (const p of acct.pos) { const v = value(p, pmYes, perpPx); if (v === null) { e += p.usd; unknown++; } else e += v; }
  return { equity: e, unknown };
}
export const fmtUsd = (x) => (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(2);
export const fmtSigned = (x) => (x >= 0 ? '+' : '-') + '$' + Math.abs(x).toFixed(2);
export const fmtPct = (x) => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
export const fmtPx = (x) => (x >= 1000 ? Math.round(x).toLocaleString('en-US') : x >= 10 ? x.toFixed(2) : x.toFixed(3));
export const cents = (x) => Math.round(x * 100) + 'c';
export function clip(s, n) { s = String(s); return s.length <= n ? s : s.slice(0, n - 1) + '~'; }
export function wrap(s, w) {
  const out = []; let line = '';
  for (const word of String(s).split(' ')) {
    if ((line + ' ' + word).trim().length > w) { if (line) out.push(line); line = word; } else line = (line + ' ' + word).trim();
  }
  if (line) out.push(line); return out;
}
