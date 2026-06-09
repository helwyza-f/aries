import { NextResponse } from "next/server";
import { fetchAccountState, fetchMarketSnapshot } from "@/lib/mt5-bridge";
import { analyzeThesis, type AgentAccountContext, type AgentMarketContext, type ThesisRequest } from "@/lib/trading-agent";

export async function POST(request: Request) {
  const payload = (await request.json()) as Partial<ThesisRequest>;

  if (!payload.thesis || payload.thesis.trim().length < 12) {
    return NextResponse.json(
      { error: "Give the agent a clear thesis with market context and intended direction." },
      { status: 400 }
    );
  }

  const symbol = payload.symbol || "XAUUSD";
  const [marketContext, accountContext] = await Promise.all([loadMarketContext(symbol), loadAccountContext(Number(payload.openTrades ?? 0))]);

  const analysis = analyzeThesis({
    symbol,
    thesis: payload.thesis,
    mode: payload.mode || "thesis_test",
    riskPercent: Number(payload.riskPercent ?? 0.25),
    maxDailyLossPercent: Number(payload.maxDailyLossPercent ?? 2),
    maxTradesPerDay: Number(payload.maxTradesPerDay ?? 4),
    openTrades: Number(payload.openTrades ?? 0),
    marketContext,
    accountContext
  });

  return NextResponse.json(analysis);
}

async function loadMarketContext(symbol: string): Promise<AgentMarketContext> {
  try {
    const snapshot = await fetchMarketSnapshot(symbol);
    return {
      source: "mt5_bridge",
      status: "online",
      symbol: snapshot.symbol,
      bid: snapshot.bid,
      ask: snapshot.ask,
      spreadPoints: snapshot.spread_points,
      atrPoints: snapshot.atr_points,
      trendScore: snapshot.trend_score,
      volatilityScore: snapshot.volatility_score,
      newsRisk: snapshot.news_risk
    };
  } catch (error) {
    return {
      source: "simulator",
      status: "offline",
      symbol: symbol.toUpperCase(),
      bid: null,
      ask: null,
      spreadPoints: null,
      atrPoints: null,
      trendScore: 0,
      volatilityScore: 0,
      newsRisk: "unknown",
      error: error instanceof Error ? error.message : "market_context_unavailable"
    };
  }
}

async function loadAccountContext(openTrades: number): Promise<AgentAccountContext> {
  try {
    const account = await fetchAccountState();
    return {
      source: "mt5_bridge",
      status: "online",
      equity: account.equity,
      balance: account.balance,
      freeMargin: account.free_margin,
      openPositions: account.open_positions,
      currency: account.currency
    };
  } catch (error) {
    return {
      source: "simulator",
      status: "offline",
      equity: null,
      balance: null,
      freeMargin: null,
      openPositions: openTrades,
      currency: "USD",
      error: error instanceof Error ? error.message : "account_context_unavailable"
    };
  }
}
