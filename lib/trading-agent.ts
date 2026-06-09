export type AgentMode = "observe" | "thesis_test" | "demo_execute" | "live_auto";

export type TradeBias = "buy" | "sell" | "neutral";

export type AgentDecision =
  | "wait"
  | "prepare_order"
  | "open_buy"
  | "open_sell"
  | "hold"
  | "exit"
  | "reject";

export type RiskVerdict = "allowed" | "blocked" | "review";

export type AgentMarketContext = {
  source: "mt5_bridge" | "simulator";
  status: "online" | "offline";
  symbol: string;
  bid: number | null;
  ask: number | null;
  spreadPoints: number | null;
  atrPoints: number | null;
  trendScore: number;
  volatilityScore: number;
  newsRisk: string;
  error?: string;
};

export type AgentAccountContext = {
  source: "mt5_bridge" | "simulator";
  status: "online" | "offline";
  equity: number | null;
  balance: number | null;
  freeMargin: number | null;
  openPositions: number;
  currency: string;
  error?: string;
};

export type ThesisRequest = {
  symbol: string;
  thesis: string;
  mode: AgentMode;
  riskPercent: number;
  maxDailyLossPercent: number;
  maxTradesPerDay: number;
  openTrades: number;
  marketContext?: AgentMarketContext;
  accountContext?: AgentAccountContext;
};

export type AgentAnalysis = {
  id: string;
  createdAt: string;
  symbol: string;
  mode: AgentMode;
  userThesis: string;
  bias: TradeBias;
  decision: AgentDecision;
  confidence: number;
  riskVerdict: RiskVerdict;
  marketContext: AgentMarketContext;
  accountContext: AgentAccountContext;
  marketRead: string[];
  tradePlan: {
    entryZone: string;
    stopLoss: string;
    takeProfitOne: string;
    takeProfitTwo: string;
    invalidation: string;
    management: string;
  };
  riskChecks: {
    label: string;
    passed: boolean;
    detail: string;
  }[];
  execution: {
    status: "not_sent" | "demo_order_sent" | "blocked";
    orderType: "market" | "limit" | "none";
    reason: string;
  };
  journalLesson: string;
};

const positiveConfirmationWords = [
  "confirmation",
  "valid",
  "bos",
  "break of structure",
  "liquidity",
  "sweep",
  "reversal",
  "demand",
  "supply",
  "displacement",
  "imbalance",
  "fvg",
  "retest"
];

const riskyWords = ["revenge", "all in", "martingale", "double", "recover", "no sl"];

export function analyzeThesis(request: ThesisRequest): AgentAnalysis {
  const normalized = request.thesis.toLowerCase();
  const marketContext = request.marketContext ?? simulatorMarketContext(request.symbol);
  const accountContext = request.accountContext ?? simulatorAccountContext(request.openTrades);
  const wantsBuy = /\bbuy\b|long|bullish|reversal up|demand/.test(normalized);
  const wantsSell = /\bsell\b|short|bearish|reversal down|supply/.test(normalized);
  const bias: TradeBias = wantsBuy && !wantsSell ? "buy" : wantsSell && !wantsBuy ? "sell" : "neutral";
  const confirmationScore = positiveConfirmationWords.reduce((score, word) => {
    return normalized.includes(word) ? score + 0.035 : score;
  }, 0.42);
  const riskPenalty = riskyWords.some((word) => normalized.includes(word)) ? 0.22 : 0;
  const contextScore = marketContextScore(bias, marketContext);
  const confidence = clamp(confirmationScore + (bias === "neutral" ? -0.08 : 0.08) + contextScore - riskPenalty, 0.18, 0.9);
  const effectiveOpenTrades = Math.max(request.openTrades, accountContext.openPositions);

  const riskChecks = [
    {
      label: "Per-trade risk",
      passed: request.riskPercent <= 0.5,
      detail:
        request.riskPercent <= 0.5
          ? `${request.riskPercent}% is inside the demo training budget.`
          : `${request.riskPercent}% is too high for an autonomous experiment.`
    },
    {
      label: "Daily loss boundary",
      passed: request.maxDailyLossPercent <= 3,
      detail:
        request.maxDailyLossPercent <= 3
          ? "Daily damage is capped before the agent can continue."
          : "Daily loss cap should be tightened before autonomous mode."
    },
    {
      label: "Trade frequency",
      passed: effectiveOpenTrades < request.maxTradesPerDay,
      detail:
        effectiveOpenTrades < request.maxTradesPerDay
          ? `The agent still has room to test a thesis today. Open exposure: ${effectiveOpenTrades}.`
          : `The agent has already reached today's trade limit. Open exposure: ${effectiveOpenTrades}.`
    },
    {
      label: "Market data link",
      passed: marketContext.status === "online" || request.mode !== "live_auto",
      detail:
        marketContext.status === "online"
          ? `MT5 context is online. Spread ${formatNullable(marketContext.spreadPoints)} points, ATR ${formatNullable(marketContext.atrPoints)} points.`
          : "Bridge is offline. Demo analysis can continue, but live auto must wait for MT5 data."
    },
    {
      label: "Spread load",
      passed: spreadIsAcceptable(marketContext),
      detail:
        marketContext.spreadPoints === null || marketContext.atrPoints === null
          ? "Spread filter is using simulator context until live MT5 data is available."
          : spreadIsAcceptable(marketContext)
            ? `Spread is ${marketContext.spreadPoints} points against ${marketContext.atrPoints} ATR points.`
            : `Spread is too heavy at ${marketContext.spreadPoints} points against ${marketContext.atrPoints} ATR points.`
    },
    {
      label: "Thesis quality",
      passed: confidence >= 0.62,
      detail:
        confidence >= 0.62
          ? "The thesis has enough structure for a planned trade."
          : "The thesis needs more confirmation before execution."
    }
  ];

  const allRiskChecksPass = riskChecks.every((check) => check.passed);
  const riskVerdict: RiskVerdict = allRiskChecksPass ? "allowed" : confidence >= 0.62 ? "review" : "blocked";
  const canExecute = request.mode === "demo_execute" && allRiskChecksPass && bias !== "neutral";
  const decision: AgentDecision = decide({ bias, confidence, riskVerdict, canExecute });

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    symbol: request.symbol.toUpperCase(),
    mode: request.mode,
    userThesis: request.thesis,
    bias,
    decision,
    confidence,
    riskVerdict,
    marketContext,
    accountContext,
    marketRead: buildMarketRead(bias, confidence, marketContext),
    tradePlan: buildTradePlan(bias),
    riskChecks,
    execution: {
      status: canExecute ? "demo_order_sent" : riskVerdict === "blocked" ? "blocked" : "not_sent",
      orderType: canExecute ? "limit" : "none",
      reason: canExecute
        ? "Demo order prepared from the thesis and accepted by the risk governor."
        : riskVerdict === "blocked"
          ? "Execution blocked until the thesis or risk settings improve."
          : "Analysis complete. Switch to demo execute mode to let the agent place a simulated order."
    },
    journalLesson: buildJournalLesson(decision, confidence)
  };
}

function decide(input: {
  bias: TradeBias;
  confidence: number;
  riskVerdict: RiskVerdict;
  canExecute: boolean;
}): AgentDecision {
  if (input.riskVerdict === "blocked") {
    return "reject";
  }

  if (input.canExecute && input.bias === "buy") {
    return "open_buy";
  }

  if (input.canExecute && input.bias === "sell") {
    return "open_sell";
  }

  if (input.confidence >= 0.72 && input.bias !== "neutral") {
    return "prepare_order";
  }

  return "wait";
}

function buildMarketRead(bias: TradeBias, confidence: number, marketContext: AgentMarketContext): string[] {
  if (bias === "neutral") {
    return [
      "Directional intent is unclear, so the agent will not manufacture a trade.",
      "The next step is to mark the intended bias and the structure that would invalidate it.",
      "This is a thesis-building state, not an execution state."
    ];
  }

  const side = bias === "buy" ? "bullish" : "bearish";
  const opposite = bias === "buy" ? "below" : "above";

  return [
    `The agent reads the thesis as ${side} and requires structure confirmation before scaling confidence.`,
    `A clean invalidation must sit ${opposite} the setup origin so the agent knows when the idea is wrong.`,
    marketContext.status === "online"
      ? `Live MT5 context is attached: bid ${marketContext.bid}, ask ${marketContext.ask}, trend score ${marketContext.trendScore}.`
      : "MT5 bridge is offline, so this run is using simulator context only.",
    confidence >= 0.72
      ? "The thesis has enough context to prepare a demo order."
      : "The thesis is promising, but the agent should wait for one more confirmation."
  ];
}

function buildTradePlan(bias: TradeBias): AgentAnalysis["tradePlan"] {
  if (bias === "buy") {
    return {
      entryZone: "Buy pullback into the confirmed demand / retest zone after displacement.",
      stopLoss: "Below the liquidity sweep low or below the demand origin.",
      takeProfitOne: "Nearest M15 liquidity pool or prior swing high.",
      takeProfitTwo: "Next H1 supply zone if momentum remains clean.",
      invalidation: "M5 close below the sweep low with no immediate reclaim.",
      management: "Move to breakeven only after TP1 pressure or clear continuation structure."
    };
  }

  if (bias === "sell") {
    return {
      entryZone: "Sell pullback into confirmed supply / retest zone after displacement.",
      stopLoss: "Above the liquidity sweep high or above the supply origin.",
      takeProfitOne: "Nearest M15 liquidity pool or prior swing low.",
      takeProfitTwo: "Next H1 demand zone if momentum remains clean.",
      invalidation: "M5 close above the sweep high with no immediate rejection.",
      management: "Move to breakeven only after TP1 pressure or clear continuation structure."
    };
  }

  return {
    entryZone: "No entry zone until direction is explicit.",
    stopLoss: "Not available.",
    takeProfitOne: "Not available.",
    takeProfitTwo: "Not available.",
    invalidation: "Define what would prove the thesis wrong.",
    management: "Wait for a directional thesis."
  };
}

function buildJournalLesson(decision: AgentDecision, confidence: number): string {
  if (decision === "open_buy" || decision === "open_sell") {
    return "The agent executed only after thesis, confidence, and risk were aligned. Review whether the planned invalidation was respected.";
  }

  if (decision === "prepare_order") {
    return "The agent found a possible trade but stayed one step before execution. This is useful training data for trigger precision.";
  }

  if (confidence < 0.62) {
    return "The thesis did not provide enough objective confirmation. Add the exact structure, timeframe, and invalidation.";
  }

  return "The agent preserved capital by waiting. Track whether patience improved entry quality.";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function marketContextScore(bias: TradeBias, marketContext: AgentMarketContext): number {
  if (marketContext.status !== "online" || bias === "neutral") {
    return 0;
  }

  const trendAlignment =
    (bias === "buy" && marketContext.trendScore > 0) || (bias === "sell" && marketContext.trendScore < 0)
      ? 0.04
      : marketContext.trendScore === 0
        ? 0
        : -0.035;
  const volatilityPenalty = marketContext.volatilityScore > 0.85 ? -0.025 : 0;
  const spreadPenalty = spreadIsAcceptable(marketContext) ? 0 : -0.07;

  return trendAlignment + volatilityPenalty + spreadPenalty;
}

function spreadIsAcceptable(marketContext: AgentMarketContext): boolean {
  if (marketContext.spreadPoints === null || marketContext.atrPoints === null) {
    return true;
  }

  return marketContext.spreadPoints <= Math.max(35, marketContext.atrPoints * 0.22);
}

function simulatorMarketContext(symbol: string): AgentMarketContext {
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
    error: "mt5_bridge_not_attached"
  };
}

function simulatorAccountContext(openTrades: number): AgentAccountContext {
  return {
    source: "simulator",
    status: "offline",
    equity: null,
    balance: null,
    freeMargin: null,
    openPositions: openTrades,
    currency: "USD",
    error: "mt5_bridge_not_attached"
  };
}

function formatNullable(value: number | null): string {
  return value === null ? "unknown" : String(value);
}
