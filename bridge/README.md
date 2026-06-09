# MT5 Bridge

This bridge runs on the Windows/VPS machine where MetaTrader 5 is installed and logged in. Aries calls it over HTTP for market data, account state, and eventually order execution.

## Install

```bash
python -m pip install MetaTrader5
```

## Read-only mode

```bash
python bridge/mt5_bridge.py --host 127.0.0.1 --port 8765
```

Endpoints:

- `GET /health`
- `GET /market/XAUUSD`
- `GET /candles/XAUUSD?timeframe=M1&limit=500`
- `GET /ticks/XAUUSD?limit=100`
- `GET /account`

## Order mode

Order mode is disabled by default. Enable it only on a demo terminal first:

```bash
python bridge/mt5_bridge.py --host 127.0.0.1 --port 8765 --enable-orders --order-token "change-me"
```

Then configure the Next.js app:

```bash
MT5_BRIDGE_URL=http://127.0.0.1:8765
MT5_ORDER_TOKEN=change-me
```

The bridge validates basic bracket shape before sending market orders:

- buy: `stop_loss < market_price < take_profit`
- sell: `take_profit < market_price < stop_loss`
