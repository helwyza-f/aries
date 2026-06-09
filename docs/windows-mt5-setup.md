# Windows MT5 Setup

Use this flow on the Windows device or VPS where MetaTrader 5 is installed.

## 1. Install app dependencies

```powershell
git clone <your-github-repo-url>
cd Aries
npm install
copy .env.example .env.local
```

Edit `.env.local` if the MT5 bridge runs on another host:

```text
MT5_BRIDGE_URL=http://127.0.0.1:8765
MT5_ORDER_TOKEN=change-me
```

## 2. Prepare MetaTrader 5

1. Open MetaTrader 5.
2. Login to the broker account.
3. Open Market Watch.
4. Make sure `XAUUSD` is visible. If your broker uses another symbol such as `XAUUSDm`, use that symbol in the app requests later.

## 3. Install Python bridge dependency

```powershell
py -m pip install MetaTrader5
```

## 4. Start read-only bridge

```powershell
py bridge\mt5_bridge.py --host 127.0.0.1 --port 8765
```

Check endpoints:

```powershell
curl http://127.0.0.1:8765/health
curl "http://127.0.0.1:8765/candles/XAUUSD?timeframe=M1&limit=100"
curl "http://127.0.0.1:8765/ticks/XAUUSD?limit=1"
```

## 5. Start Aries

In another terminal:

```powershell
npm run dev
```

Open:

```text
http://localhost:3000
```

## 6. Demo order mode

Only enable this on a demo account first:

```powershell
py bridge\mt5_bridge.py --host 127.0.0.1 --port 8765 --enable-orders --order-token "change-me"
```

Real account automation should stay disabled until demo execution, journaling, and risk gates have been proven.
