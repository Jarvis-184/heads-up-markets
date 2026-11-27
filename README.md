# Heads Up Markets

Live prediction-market odds and perp prices on Even G2 glasses, with one-tap and voice **paper** trading.

Hackathon: Even Realities "Heads Up". Track 02, Crypto & DeFi.

**What existed before 23 Nov 2026:** nothing. This project was written from scratch on 28 Nov 2026. No earlier code is reused.

## What it does

- **Read:** Polymarket markets with live YES % and 24h move. One market at a glance: question, YES/NO price, volume, end date. Hyperliquid prices for BTC, ETH, SOL and HYPE with 24h move and funding (public read-only data).
- **Write:** paper bets (YES/NO) and paper long/short at 1x. Every order goes through a confirm screen (one tap to confirm, one to cancel).
- **Positions:** marked to live prices, with equity and PnL. Close any position with one tap and a confirm.
- **Voice:** tap to talk (5 s). The app server sends the audio to Gemini, which returns an intent such as "bet yes 20 on <market>", "short bitcoin 50" or "show my positions". The intent is validated, then it always lands on the confirm screen. Voice never trades alone.

## Safety

- Paper money only. $1000 start balance, max $100 per order.
- No wallet, no keys, no signing, no real orders. Only public read-only market data.
- The paper account lives in the Even bridge local storage on the phone.
- Settled markets (YES under 4% or over 96%) are hidden.

## Architecture

- `src/app.js`: glasses UI built on `@evenrealities/even_hub_sdk` (list and text containers, tap, swipe, double-tap back).
- `src/logic.js`: pure paper-trading logic (orders, limits, PnL), unit tested.
- `server.cjs`: small Node server. Serves the built app, proxies Polymarket and Hyperliquid reads (`/api/markets`, `/api/perps`) and `/api/voice` (audio to Gemini, strict intent schema).
- `app.json`: Even Hub manifest. The network whitelist must list your server URL.

## Run and test

```
npm install
npm test                     # 14 tests: logic + server
GEMINI_KEY=... npm start     # or set GEM_GATEWAY to a Gemini-compatible gateway URL; default port 8080
npm run build                # bundles to dist/
npx @evenrealities/evenhub-simulator http://localhost:8080
```

To pack for the glasses, set your server URL in `app.json` (whitelist) and use `@evenrealities/evenhub-cli` to produce an `.ehpk`.

Live demo backend used for the video: https://bounty-uncle-g2-b626w.sprites.app (paper data only, may be taken down after the contest).

## Honest limits

- Tested in the official Even Hub simulator (v0.9.5) only. **Not tested on real G2 hardware.**
- The voice path was tested with a recorded command replayed into the app (hidden `?demo_pcm=` hook). The real glasses microphone path is untested.
- Polymarket and Hyperliquid data come from public endpoints and can lag or change shape.

## Feature requests for Even Hub

1. Document the Linux simulator dependency on webkit2gtk-4.1 libraries (I had to extract them manually).
2. A way to inject audio files into the simulator so voice apps can be tested without a mic.
