import { NextResponse } from "next/server";
import { fetchAccountState } from "@/lib/mt5-bridge";

export async function GET() {
  try {
    const account = await fetchAccountState();
    return NextResponse.json(account);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "account_state_failed" },
      { status: 502 }
    );
  }
}
