"use client";

import {
  Activity,
  BadgeCheck,
  Brain,
  CircleStop,
  ClipboardList,
  DatabaseZap,
  Gauge,
  Play,
  Radar,
  RefreshCw,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { RealtimeTradingChart } from "@/components/RealtimeTradingChart";
import type { AgentAccountContext, AgentAnalysis, AgentMarketContext, AgentMode } from "@/lib/trading-agent";

const sampleThesis =
  "XAUUSD swept Asian low, price rejected from M15 demand, bullish displacement is forming, and I want the AI to find a buy reversal only after break of structure confirmation.";

export default function Home() {
  const [mode, setMode] = useState<AgentMode>("thesis_test");
  const [thesis, setThesis] = useState(sampleThesis);
  const [riskPercent, setRiskPercent] = useState(0.25);
  const [maxDailyLossPercent, setMaxDailyLossPercent] = useState(2);
  const [maxTradesPerDay, setMaxTradesPerDay] = useState(4);
  const [openTrades, setOpenTrades] = useState(0);
  const [analysis, setAnalysis] = useState<AgentAnalysis | null>(null);
  const [journal, setJournal] = useState<AgentAnalysis[]>([]);
  const [marketContext, setMarketContext] = useState<AgentMarketContext | null>(null);
  const [accountContext, setAccountContext] = useState<AgentAccountContext | null>(null);
  const [dataError, setDataError] = useState("");
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const activeMode = useMemo(() => modes.find((item) => item.id === mode), [mode]);
  const displayedMarket = analysis?.marketContext ?? marketContext;
  const displayedAccount = analysis?.accountContext ?? accountContext;

  useEffect(() => {
    void refreshDataContext();
  }, []);

  async function refreshDataContext() {
    setIsRefreshingData(true);
    setDataError("");

    const [marketResult, accountResult] = await Promise.allSettled([fetch("/api/market?symbol=XAUUSD"), fetch("/api/account")]);

    if (marketResult.status === "fulfilled") {
      const payload = await safeJson(marketResult.value);
      if (marketResult.value.ok) {
        setMarketContext({
          source: "mt5_bridge",
          status: "online",
          symbol: payload.symbol,
          bid: payload.bid,
          ask: payload.ask,
          spreadPoints: payload.spread_points,
          atrPoints: payload.atr_points,
          trendScore: payload.trend_score,
          volatilityScore: payload.volatility_score,
          newsRisk: payload.news_risk
        });
      } else {
        setMarketContext(simulatorMarketContext(payload.error));
      }
    } else {
      setMarketContext(simulatorMarketContext("market_snapshot_failed"));
    }

    if (accountResult.status === "fulfilled") {
      const payload = await safeJson(accountResult.value);
      if (accountResult.value.ok) {
        setAccountContext({
          source: "mt5_bridge",
          status: "online",
          equity: payload.equity,
          balance: payload.balance,
          freeMargin: payload.free_margin,
          openPositions: payload.open_positions,
          currency: payload.currency
        });
      } else {
        setAccountContext(simulatorAccountContext(openTrades, payload.error));
      }
    } else {
      setAccountContext(simulatorAccountContext(openTrades, "account_state_failed"));
    }

    if (
      marketResult.status === "rejected" ||
      accountResult.status === "rejected" ||
      (marketResult.status === "fulfilled" && !marketResult.value.ok) ||
      (accountResult.status === "fulfilled" && !accountResult.value.ok)
    ) {
      setDataError("MT5 bridge offline. Aries is using simulator context.");
    }

    setIsRefreshingData(false);
  }

  async function submitThesis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setError("");

    const response = await fetch("/api/analyze-thesis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        symbol: "XAUUSD",
        thesis,
        mode,
        riskPercent,
        maxDailyLossPercent,
        maxTradesPerDay,
        openTrades
      })
    });

    const payload = await response.json();
    setIsLoading(false);

    if (!response.ok) {
      setError(payload.error || "The agent could not analyze the thesis.");
      return;
    }

    setAnalysis(payload);
    setMarketContext(payload.marketContext);
    setAccountContext(payload.accountContext);
    setJournal((items) => [payload, ...items].slice(0, 6));

    if (payload.execution.status === "demo_order_sent") {
      setOpenTrades((value) => value + 1);
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Brain size={22} />
          </div>
          <div>
            <strong>Aries</strong>
            <span>AI Trader OS</span>
          </div>
        </div>

        <nav className="nav-list" aria-label="Main">
          <a className="active" href="#command">
            <Radar size={18} />
            Command
          </a>
          <a href="#risk">
            <ShieldCheck size={18} />
            Risk
          </a>
          <a href="#journal">
            <ClipboardList size={18} />
            Journal
          </a>
        </nav>

        <div className="agent-state">
          <span>Agent state</span>
          <strong>{activeMode?.label}</strong>
          <p>{activeMode?.description}</p>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">XAUUSD autonomous thesis lab</p>
            <h1>Train the AI to trade your thesis, then let demo execution prove it.</h1>
          </div>
          <button className="kill-switch" type="button">
            <CircleStop size={18} />
            Kill switch
          </button>
        </header>

        <section className="status-grid" aria-label="System status">
          <Metric
            icon={<Activity size={18} />}
            label="XAUUSD"
            value={displayedMarket?.bid && displayedMarket?.ask ? `${displayedMarket.bid}/${displayedMarket.ask}` : "Waiting"}
            detail={displayedMarket?.status === "online" ? "Live MT5 bid/ask" : "Simulator context"}
          />
          <Metric
            icon={<Gauge size={18} />}
            label="Open trades"
            value={`${displayedAccount?.openPositions ?? openTrades}/${maxTradesPerDay}`}
            detail={displayedAccount?.status === "online" ? "MT5 account exposure" : "Demo exposure counter"}
          />
          <Metric icon={<ShieldCheck size={18} />} label="Risk/trade" value={`${riskPercent}%`} detail="Autonomous budget" />
          <Metric
            icon={<Sparkles size={18} />}
            label="Data link"
            value={displayedMarket?.status === "online" ? "Online" : "Offline"}
            detail={displayedMarket?.source === "mt5_bridge" ? "MT5 bridge attached" : "Simulator fallback"}
          />
        </section>

        <section className="data-strip" aria-label="Market data pipeline">
          <div>
            <DatabaseZap size={18} />
            <span>
              Spread {formatNumber(displayedMarket?.spreadPoints)} pts · ATR {formatNumber(displayedMarket?.atrPoints)} pts · Trend{" "}
              {formatNumber(displayedMarket?.trendScore)}
            </span>
          </div>
          <div>
            <span>
              Equity {formatMoney(displayedAccount?.equity, displayedAccount?.currency)} · Free margin{" "}
              {formatMoney(displayedAccount?.freeMargin, displayedAccount?.currency)}
            </span>
            <button disabled={isRefreshingData} onClick={refreshDataContext} type="button">
              <RefreshCw size={16} />
              {isRefreshingData ? "Refreshing" : "Refresh"}
            </button>
          </div>
        </section>
        {dataError ? <p className="data-error">{dataError}</p> : null}

        <RealtimeTradingChart />

        <div className="main-grid" id="command">
          <form className="thesis-panel" onSubmit={submitThesis}>
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Human thesis input</p>
                <h2>Tell the agent what you see</h2>
              </div>
              <button className="primary-button" disabled={isLoading} type="submit">
                <Play size={17} />
                {isLoading ? "Analyzing" : "Run agent"}
              </button>
            </div>

            <div className="mode-tabs" role="tablist" aria-label="Agent mode">
              {modes.map((item) => (
                <button
                  aria-selected={mode === item.id}
                  className={mode === item.id ? "selected" : ""}
                  key={item.id}
                  onClick={() => setMode(item.id)}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className="field-label" htmlFor="thesis">
              Market thesis
            </label>
            <textarea id="thesis" value={thesis} onChange={(event) => setThesis(event.target.value)} />
            {error ? <p className="error-text">{error}</p> : null}

            <div className="risk-controls" id="risk">
              <NumberField label="Risk per trade" suffix="%" value={riskPercent} min={0.05} max={2} step={0.05} onChange={setRiskPercent} />
              <NumberField
                label="Daily loss cap"
                suffix="%"
                value={maxDailyLossPercent}
                min={0.5}
                max={8}
                step={0.5}
                onChange={setMaxDailyLossPercent}
              />
              <NumberField label="Max trades" suffix="/day" value={maxTradesPerDay} min={1} max={12} step={1} onChange={setMaxTradesPerDay} />
            </div>
          </form>

          <AgentPanel analysis={analysis} />
        </div>

        <section className="journal-section" id="journal">
          <div className="section-title">
            <p className="eyebrow">Learning memory</p>
            <h2>Decision journal</h2>
          </div>
          <div className="journal-list">
            {journal.length === 0 ? (
              <div className="empty-state">
                <ClipboardList size={22} />
                <span>No agent decisions yet.</span>
              </div>
            ) : (
              journal.map((item) => (
                <article className="journal-card" key={item.id}>
                  <div>
                    <strong>{formatDecision(item.decision)}</strong>
                    <p>{item.journalLesson}</p>
                  </div>
                  <span>{Math.round(item.confidence * 100)}%</span>
                </article>
              ))
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

async function safeJson(response: Response) {
  try {
    return await response.json();
  } catch {
    return { error: `non_json_response:${response.status}` };
  }
}

function AgentPanel({ analysis }: { analysis: AgentAnalysis | null }) {
  if (!analysis) {
    return (
      <section className="agent-panel waiting">
        <Brain size={30} />
        <h2>Agent is waiting for your thesis</h2>
        <p>Start with your own market read. The agent will validate context, prepare a plan, and demo execute only when mode and risk allow it.</p>
      </section>
    );
  }

  return (
    <section className="agent-panel">
      <div className="decision-header">
        <div>
          <p className="eyebrow">Agent verdict</p>
          <h2>{formatDecision(analysis.decision)}</h2>
        </div>
        <div className={`confidence ${analysis.riskVerdict}`}>{Math.round(analysis.confidence * 100)}%</div>
      </div>

      <div className="execution-strip">
        <BadgeCheck size={18} />
        <span>{analysis.execution.reason}</span>
      </div>

      <div className="context-grid">
        <PlanItem
          label="Market context"
          value={`${analysis.marketContext.status} · spread ${formatNumber(analysis.marketContext.spreadPoints)} pts · volatility ${formatNumber(
            analysis.marketContext.volatilityScore
          )}`}
        />
        <PlanItem
          label="Account context"
          value={`${analysis.accountContext.status} · positions ${analysis.accountContext.openPositions} · equity ${formatMoney(
            analysis.accountContext.equity,
            analysis.accountContext.currency
          )}`}
        />
      </div>

      <div className="read-list">
        {analysis.marketRead.map((item) => (
          <p key={item}>{item}</p>
        ))}
      </div>

      <div className="plan-grid">
        <PlanItem label="Entry" value={analysis.tradePlan.entryZone} />
        <PlanItem label="Stop loss" value={analysis.tradePlan.stopLoss} />
        <PlanItem label="TP1" value={analysis.tradePlan.takeProfitOne} />
        <PlanItem label="TP2" value={analysis.tradePlan.takeProfitTwo} />
        <PlanItem label="Invalidation" value={analysis.tradePlan.invalidation} />
        <PlanItem label="Management" value={analysis.tradePlan.management} />
      </div>

      <div className="checks">
        {analysis.riskChecks.map((check) => (
          <div className={check.passed ? "check passed" : "check failed"} key={check.label}>
            <span>{check.passed ? "Pass" : "Block"}</span>
            <div>
              <strong>{check.label}</strong>
              <p>{check.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Metric({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return (
    <article className="metric">
      <div>{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{detail}</p>
    </article>
  );
}

function NumberField({
  label,
  suffix,
  value,
  min,
  max,
  step,
  onChange
}: {
  label: string;
  suffix: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="number-field">
      <span>{label}</span>
      <div>
        <input min={min} max={max} step={step} type="number" value={value} onChange={(event) => onChange(Number(event.target.value))} />
        <small>{suffix}</small>
      </div>
    </label>
  );
}

function PlanItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="plan-item">
      <span>{label}</span>
      <p>{value}</p>
    </div>
  );
}

function formatDecision(decision: string) {
  return decision
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return "unknown";
  }

  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatMoney(value: number | null | undefined, currency = "USD") {
  if (value === null || value === undefined) {
    return "unknown";
  }

  return `${currency} ${Math.round(value).toLocaleString()}`;
}

function simulatorMarketContext(error: string): AgentMarketContext {
  return {
    source: "simulator",
    status: "offline",
    symbol: "XAUUSD",
    bid: null,
    ask: null,
    spreadPoints: null,
    atrPoints: null,
    trendScore: 0,
    volatilityScore: 0,
    newsRisk: "unknown",
    error
  };
}

function simulatorAccountContext(openPositions: number, error: string): AgentAccountContext {
  return {
    source: "simulator",
    status: "offline",
    equity: null,
    balance: null,
    freeMargin: null,
    openPositions,
    currency: "USD",
    error
  };
}

const modes: { id: AgentMode; label: string; description: string }[] = [
  {
    id: "observe",
    label: "Observe",
    description: "Analyze only. No order preparation."
  },
  {
    id: "thesis_test",
    label: "Thesis test",
    description: "Validate your idea and prepare a plan."
  },
  {
    id: "demo_execute",
    label: "Demo execute",
    description: "The agent can send simulated orders when allowed."
  },
  {
    id: "live_auto",
    label: "Live auto",
    description: "Designed for future broker execution with hard capital controls."
  }
];
