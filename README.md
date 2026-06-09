# Aries AI Trader

Aries is an AI trader operating system for XAUUSD. The goal is not to build a simple rule-only EA. The goal is to build an AI trading agent that can read market context, test a human thesis, form its own thesis, manage trades in demo, learn from outcomes, and only later graduate into live automation with capital protection.

This README is intentionally detailed so another AI or developer can continue the project on a different machine without losing context.

## Product Vision

The user trades forex, especially gold/XAUUSD, and has a recurring emotional problem: entering from a valid setup but closing too early or too late. Aries is meant to become an autonomous AI trader/copilot that removes emotional trade management.

The intended interaction model:

```text
User thesis:
"XAUUSD looks like a reversal after liquidity sweep. Find a buy."

Aries:
1. Reads live market data.
2. Checks structure, sweep, BOS, volatility, spread, and account exposure.
3. Validates or rejects the thesis.
4. Marks the setup on chart.
5. Creates entry, SL, TP, invalidation, and management plan.
6. Executes only in demo first.
7. Journals decision, result, and lesson.
8. Uses memory to improve future decisions.
```

The long-term destination is live auto mode, but live order execution must remain gated by demo proof, risk limits, and explicit bridge configuration.

## Current Status

The current app is a working local prototype with:

- Next.js dashboard.
- XAUUSD command center.
- Human thesis input.
- Agent mode selection: `Observe`, `Thesis test`, `Demo execute`, `Live auto`.
- TypeScript thesis analyzer and risk governor.
- MT5 bridge scaffold in Python.
- Live/simulator market context pipeline.
- TradingView-style realtime chart using `lightweight-charts`.
- EMA 20, SMA 50, volume histogram.
- Timeframes: `M1`, `M5`, `M15`.
- Tick polling every second.
- Simulator fallback when MT5 bridge is offline.
- AI chart overlays:
  - Sweep marker.
  - BOS marker.
  - Entry thesis marker.
  - Entry line.
  - SL line.
  - TP1 / TP2 lines.
  - Invalidation line.
  - Entry zone top/bottom.
  - Light DOM trendline/zone/level overlay.
- Decision journal in browser state.
- Windows MT5 setup documentation.

## Tech Stack

- App: Next.js App Router.
- UI: React 19.
- Chart: `lightweight-charts` 5.x.
- Icons: `lucide-react`.
- Agent/risk logic: TypeScript in `lib/trading-agent.ts`.
- Broker bridge: Python HTTP server in `bridge/mt5_bridge.py`.
- Broker platform target: MetaTrader 5 on Windows/VPS.

There is no database yet. Journal state is currently in-memory/browser state.

## Repository Map

```text
app/
  api/
    account/route.ts          Proxy to MT5 bridge /account.
    analyze-thesis/route.ts   Main agent analysis endpoint.
    candles/route.ts          Proxy to MT5 bridge /candles/{symbol}.
    market/route.ts           Proxy to MT5 bridge /market/{symbol}.
    ticks/route.ts            Proxy to MT5 bridge /ticks/{symbol}.
  globals.css                 Main app styling.
  layout.tsx                  Root layout.
  page.tsx                    Main dashboard and thesis command center.

bridge/
  mt5_bridge.py               Python bridge that runs beside MT5.
  README.md                   Bridge-specific instructions.

components/
  RealtimeTradingChart.tsx    TradingView-style chart, indicators, overlays.

docs/
  windows-mt5-setup.md        Windows setup for clone, MT5, bridge, app.

lib/
  mt5-bridge.ts               Server-side bridge client and data types.
  trading-agent.ts            Thesis analyzer, context model, risk checks.

.env.example                  Expected local env values.
```

## Architecture

```text
Browser dashboard
  -> /api/market?symbol=XAUUSD
  -> /api/candles?symbol=XAUUSD&timeframe=M1
  -> /api/ticks?symbol=XAUUSD
  -> /api/account
  -> /api/analyze-thesis

Next.js API routes
  -> lib/mt5-bridge.ts
  -> MT5 bridge HTTP server

MT5 bridge
  -> MetaTrader5 Python package
  -> logged-in MT5 terminal

Agent analysis
  -> user thesis
  -> market context
  -> account context
  -> risk governor
  -> decision + trade plan + chart context
```

## Data Pipeline

The data pipeline currently has two modes.

### Live MT5 Mode

When `bridge/mt5_bridge.py` is running on the MT5 machine:

```text
MT5 terminal
  -> Python MetaTrader5 package
  -> bridge/mt5_bridge.py
  -> Next.js proxy routes
  -> dashboard chart and agent context
```

Bridge endpoints:

```text
GET /health
GET /market/XAUUSD
GET /candles/XAUUSD?timeframe=M1&limit=500
GET /ticks/XAUUSD?limit=1
GET /account
POST /orders
```

Next.js app endpoints:

```text
GET /api/market?symbol=XAUUSD
GET /api/candles?symbol=XAUUSD&timeframe=M1&limit=500
GET /api/ticks?symbol=XAUUSD&limit=1
GET /api/account
POST /api/analyze-thesis
```

### Simulator Fallback Mode

If MT5 bridge is offline, the dashboard must not break. The chart generates simulator candles and simulated tick updates. The data strip shows `Offline` / `Simulator fallback`. This is intentional so UI and agent workflows can still be developed on macOS or any machine without MT5.

## MT5 Bridge

The bridge must run on the Windows/VPS machine where MetaTrader 5 is installed and logged in.

Install dependency:

```bash
python -m pip install MetaTrader5
```

Start read-only bridge:

```bash
python bridge/mt5_bridge.py --host 127.0.0.1 --port 8765
```

Start demo order mode:

```bash
python bridge/mt5_bridge.py --host 127.0.0.1 --port 8765 --enable-orders --order-token "change-me"
```

Order sending is disabled unless `--enable-orders` is set. Keep this disabled for live accounts until demo trading and risk gates are proven.

See [docs/windows-mt5-setup.md](docs/windows-mt5-setup.md) for the Windows handoff.

## Environment

Copy the sample env:

```bash
cp .env.example .env.local
```

Expected values:

```text
MT5_BRIDGE_URL=http://127.0.0.1:8765
MT5_ORDER_TOKEN=change-me
```

`MT5_ORDER_TOKEN` is reserved for broker order calls. Read-only chart/market endpoints do not need the token.

## Run Locally

```bash
npm install
npm run dev
```

Open:

```text
http://localhost:3000
```

Build:

```bash
npm run typecheck
npm run build
```

Python bridge syntax check:

```bash
python3 -m py_compile bridge/mt5_bridge.py
```

Important dev note: do not run `npm run build` while `npm run dev` is still serving active chart polling. Both use `.next`, and concurrent use can corrupt the dev build output. Stop the dev server first, or run:

```bash
rm -rf .next
npm run build
```

## Agent Model

The current agent is a structured TypeScript analyzer, not a real LLM yet.

File:

```text
lib/trading-agent.ts
```

Inputs:

- `symbol`
- `thesis`
- `mode`
- risk settings
- open trade count
- market context
- account context

Outputs:

- bias: `buy`, `sell`, or `neutral`
- decision: `wait`, `prepare_order`, `open_buy`, `open_sell`, `reject`
- confidence score
- risk verdict: `allowed`, `review`, `blocked`
- market read
- trade plan
- risk checks
- execution status
- journal lesson

The next AI step is to add an LLM adapter that returns strict JSON and then pass that JSON through the same risk governor.

## Risk Governor

The strategy can become more flexible over time, but account protection should remain separate and deterministic.

Current risk checks include:

- per-trade risk
- daily loss boundary
- trade frequency
- market data link
- spread load
- thesis quality

Future risk checks should add:

- max daily realized loss from account history
- max floating loss
- max symbol exposure
- max correlated exposure
- news blackout window
- max spread by session
- minimum RR
- kill switch state
- broker account mode validation

## Chart System

File:

```text
components/RealtimeTradingChart.tsx
```

Current chart features:

- `lightweight-charts` canvas chart.
- Candlestick series.
- EMA 20 line.
- SMA 50 line.
- Volume histogram on overlay scale.
- M1/M5/M15 timeframe switcher.
- Tick update every second.
- Simulator fallback.
- AI markers via `createSeriesMarkers`.
- Price lines via `createPriceLine`.
- DOM overlay for light zone/trendline/manual-level visual layer.

Current chart overlays are generated from recent candle structure in `buildAiOverlay`. They are heuristic/simulator logic for now. Future work should connect this to the real agent/LLM decision output.

## Current Limitations

- No persistent database yet.
- No real LLM adapter yet.
- No real order execution from the web app yet.
- No auth.
- No production deployment config.
- No backtesting engine yet.
- No news calendar integration.
- Drawing tools are light visual overlays, not full interactive TradingView drawing objects yet.
- AI markers are heuristic placeholders until the agent returns structured setup annotations.

## Next High-Value Work

1. Add LLM adapter with strict JSON schema:
   - setup type
   - thesis verdict
   - confidence
   - invalidation
   - entry zone
   - SL/TP
   - chart annotations
   - management plan

2. Persist decisions:
   - PostgreSQL
   - trade thesis table
   - agent decision table
   - chart annotation table
   - trade outcome table

3. Connect chart overlays to agent output:
   - use `/api/analyze-thesis` result to render markers
   - show agent-generated sweep/BOS/entry/invalidation
   - store annotations with each journal entry

4. Add demo execution:
   - paper order store first
   - then MT5 demo order bridge
   - never enable real account first

5. Add live trade monitor:
   - active positions
   - entry/SL/TP overlay
   - thesis still valid/invalidated state
   - partial close and breakeven rules

6. Add evaluation:
   - win rate
   - average R
   - max drawdown
   - early close vs planned exit
   - setup performance by session

## Safety Principle

The AI can think, test thesis, experiment in demo, and learn. The risk governor protects the account.

Hard limits should not be removed just because the AI becomes more capable. They can be relaxed after proven demo performance, but some survival rules should always exist:

- max risk per trade
- max daily loss
- max exposure
- max spread/slippage
- kill switch
- no live trading unless bridge/account mode is explicitly approved

## Handoff Notes For Another AI

If continuing this project:

1. Keep the product direction: autonomous AI trader for XAUUSD, not a generic trading dashboard.
2. Preserve simulator fallback so development works without MT5.
3. Do not let LLM output directly bypass risk checks.
4. Use structured JSON between LLM, risk governor, execution, and chart overlays.
5. Treat MT5 order mode as demo-only until explicitly told otherwise.
6. Before push/build, run:

```bash
python3 -m py_compile bridge/mt5_bridge.py
npm run typecheck
npm run build
```

7. Stop `npm run dev` before production build if active chart polling is running.

## GitHub Push Notes

This local repo currently has no remote configured unless the user adds one.

After creating a GitHub repo:

```bash
git remote add origin <github-repo-url>
git add .
git commit -m "Initial Aries AI trader prototype"
git push -u origin main
```

If the default branch is still `master`, either push `master` or rename:

```bash
git branch -M main
git push -u origin main
```
