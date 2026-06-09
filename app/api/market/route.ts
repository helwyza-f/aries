import { NextResponse } from "next/server";
import { fetchMarketSnapshot } from "@/lib/mt5-bridge";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const symbol = url.searchParams.get("symbol") || "XAUUSD";
    const snapshot = await fetchMarketSnapshot(symbol);
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "market_snapshot_failed" },
      { status: 502 }
    );
  }
}
