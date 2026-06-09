import { NextResponse } from "next/server";
import { fetchCandles } from "@/lib/mt5-bridge";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const symbol = url.searchParams.get("symbol") || "XAUUSD";
    const timeframe = url.searchParams.get("timeframe") || "M1";
    const limit = Number(url.searchParams.get("limit") || "500");
    const candles = await fetchCandles(symbol, timeframe, limit);
    return NextResponse.json(candles);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "candles_unavailable" },
      { status: 502 }
    );
  }
}
