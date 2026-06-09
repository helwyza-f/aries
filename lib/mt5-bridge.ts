export type MarketSnapshot = {
  symbol: string;
  bid: number;
  ask: number;
  spread_points: number;
  atr_points: number;
  trend_score: number;
  volatility_score: number;
  session: string;
  news_risk: string;
  features: Record<string, unknown>;
};

export type AccountState = {
  login: number;
  server: string;
  trade_mode: number;
  equity: number;
  balance: number;
  free_margin: number;
  daily_realized_pnl: number;
  open_risk_percent: number;
  open_positions: number;
  currency: string;
};

export type BridgeCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type CandleHistory = {
  symbol: string;
  timeframe: string;
  point: number;
  candles: BridgeCandle[];
};

export type BridgeTick = {
  time: number;
  bid: number;
  ask: number;
  last: number;
  volume: number;
};

export type TickHistory = {
  symbol: string;
  ticks: BridgeTick[];
};

const bridgeUrl = process.env.MT5_BRIDGE_URL || "http://127.0.0.1:8765";

export async function fetchMarketSnapshot(symbol: string): Promise<MarketSnapshot> {
  return fetchBridge<MarketSnapshot>(`/market/${encodeURIComponent(symbol)}`);
}

export async function fetchAccountState(): Promise<AccountState> {
  return fetchBridge<AccountState>("/account");
}

export async function fetchCandles(symbol: string, timeframe: string, limit: number): Promise<CandleHistory> {
  return fetchBridge<CandleHistory>(`/candles/${encodeURIComponent(symbol)}?timeframe=${encodeURIComponent(timeframe)}&limit=${limit}`);
}

export async function fetchTicks(symbol: string, limit: number): Promise<TickHistory> {
  return fetchBridge<TickHistory>(`/ticks/${encodeURIComponent(symbol)}?limit=${limit}`);
}

async function fetchBridge<T>(path: string): Promise<T> {
  const response = await fetch(`${bridgeUrl}${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
    headers: {
      Accept: "application/json"
    }
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || `mt5_bridge_error:${response.status}`);
  }

  return payload as T;
}
