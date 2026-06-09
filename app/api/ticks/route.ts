import { NextResponse } from "next/server";
import { fetchTicks } from "@/lib/mt5-bridge";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const symbol = url.searchParams.get("symbol") || "XAUUSD";
    const limit = Number(url.searchParams.get("limit") || "20");
    const ticks = await fetchTicks(symbol, limit);
    return NextResponse.json(ticks);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "ticks_unavailable" },
      { status: 502 }
    );
  }
}
