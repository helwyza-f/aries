"use client";

import { Activity, BarChart3, Boxes, Crosshair, LineChart, MapPin, RefreshCw, Ruler, Target, TrendingUp, Wifi, WifiOff } from "lucide-react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  LineStyle,
  type SeriesMarker,
  type Time,
  type UTCTimestamp
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";

type Timeframe = "M1" | "M5" | "M15";

type BridgeCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type BridgeTick = {
  time: number;
  bid: number;
  ask: number;
  last: number;
  volume: number;
};

type AiOverlay = {
  bias: "reversal_buy" | "reversal_sell";
  sweep: { time: UTCTimestamp; price: number; label: string };
  bos: { time: UTCTimestamp; price: number; label: string };
  entry: number;
  stopLoss: number;
  takeProfitOne: number;
  takeProfitTwo: number;
  invalidation: number;
  zoneTop: number;
  zoneBottom: number;
  thesis: string;
};

type DrawingMode = "none" | "level" | "zone" | "trendline";

const timeframeSeconds: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900
};

export function RealtimeTradingChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const smaSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const candlesRef = useRef<CandlestickData[]>([]);
  const volumesRef = useRef<HistogramData[]>([]);
  const [timeframe, setTimeframe] = useState<Timeframe>("M1");
  const [chartStatus, setChartStatus] = useState<"connecting" | "live" | "simulator">("connecting");
  const [lastPrice, setLastPrice] = useState<number | null>(null);
  const [spread, setSpread] = useState<number | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showSma, setShowSma] = useState(true);
  const [showVolume, setShowVolume] = useState(true);
  const [showAiMarkers, setShowAiMarkers] = useState(true);
  const [showTradeOverlay, setShowTradeOverlay] = useState(true);
  const [showDrawings, setShowDrawings] = useState(true);
  const [drawingMode, setDrawingMode] = useState<DrawingMode>("none");
  const [aiOverlay, setAiOverlay] = useState<AiOverlay | null>(null);

  const statusLabel = useMemo(() => {
    if (chartStatus === "live") {
      return "MT5 live";
    }
    if (chartStatus === "simulator") {
      return "Simulator";
    }
    return "Connecting";
  }, [chartStatus]);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: {
        background: { color: "#101414", type: ColorType.Solid },
        textColor: "#cbd5d0"
      },
      grid: {
        horzLines: { color: "rgba(255,255,255,0.06)" },
        vertLines: { color: "rgba(255,255,255,0.04)" }
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.12)"
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.12)",
        timeVisible: true,
        secondsVisible: false
      },
      crosshair: {
        mode: 1
      }
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#18a058",
      downColor: "#d94b4b",
      borderUpColor: "#18a058",
      borderDownColor: "#d94b4b",
      wickUpColor: "#18a058",
      wickDownColor: "#d94b4b",
      priceLineColor: "#d6a34a",
      priceLineWidth: 2
    });
    const emaSeries = chart.addSeries(LineSeries, {
      color: "#4ea1ff",
      lineWidth: 2,
      priceLineVisible: false
    });
    const smaSeries = chart.addSeries(LineSeries, {
      color: "#d6a34a",
      lineWidth: 2,
      priceLineVisible: false
    });
    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: "rgba(154, 170, 162, 0.35)",
      priceFormat: { type: "volume" },
      priceScaleId: "",
      priceLineVisible: false
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.8,
        bottom: 0
      }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    emaSeriesRef.current = emaSeries;
    smaSeriesRef.current = smaSeries;
    volumeSeriesRef.current = volumeSeries;
    markersRef.current = createSeriesMarkers(candleSeries, []);

    return () => {
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      emaSeriesRef.current = null;
      smaSeriesRef.current = null;
      volumeSeriesRef.current = null;
      markersRef.current?.detach();
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;

    async function bootChart() {
      setChartStatus("connecting");
      const initialCandles = await loadInitialCandles(timeframe);
      if (cancelled) {
        return;
      }

      candlesRef.current = initialCandles.candles;
      volumesRef.current = initialCandles.volumes;
      setAiOverlay(buildAiOverlay(initialCandles.candles));
      setChartStatus(initialCandles.source);
      setLastPrice(initialCandles.candles.at(-1)?.close ?? null);
      renderSeries();
      chartRef.current?.timeScale().fitContent();

      interval = setInterval(async () => {
        const tick = await loadLatestTick(candlesRef.current.at(-1)?.close ?? 2335);
        if (cancelled) {
          return;
        }
        updateLatestCandle(tick, timeframe);
        setAiOverlay(buildAiOverlay(candlesRef.current));
        setChartStatus(tick.source);
        setLastPrice(tick.price);
        setSpread(tick.spread);
        renderSeries();
      }, 1000);
    }

    void bootChart();

    return () => {
      cancelled = true;
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [timeframe]);

  useEffect(() => {
    renderSeries();
  }, [showEma, showSma, showVolume, showAiMarkers, showTradeOverlay, aiOverlay]);

  function renderSeries() {
    candleSeriesRef.current?.setData(candlesRef.current);
    emaSeriesRef.current?.setData(showEma ? ema(candlesRef.current, 20) : []);
    smaSeriesRef.current?.setData(showSma ? sma(candlesRef.current, 50) : []);
    volumeSeriesRef.current?.setData(showVolume ? volumesRef.current : []);
    markersRef.current?.setMarkers(showAiMarkers && aiOverlay ? overlayMarkers(aiOverlay) : []);
    renderPriceLines();
  }

  function renderPriceLines() {
    const series = candleSeriesRef.current;
    if (!series) {
      return;
    }

    for (const line of priceLinesRef.current) {
      series.removePriceLine(line);
    }
    priceLinesRef.current = [];

    if (!aiOverlay) {
      return;
    }

    const lines = [
      ...(showTradeOverlay
        ? [
            { price: aiOverlay.entry, title: "Entry", color: "#4ea1ff", lineStyle: LineStyle.Solid },
            { price: aiOverlay.stopLoss, title: "SL", color: "#d94b4b", lineStyle: LineStyle.Solid },
            { price: aiOverlay.takeProfitOne, title: "TP1", color: "#18a058", lineStyle: LineStyle.Solid },
            { price: aiOverlay.takeProfitTwo, title: "TP2", color: "#18a058", lineStyle: LineStyle.Dashed },
            { price: aiOverlay.invalidation, title: "Invalidation", color: "#ff7a59", lineStyle: LineStyle.Dotted }
          ]
        : []),
      ...(showDrawings
        ? [
            { price: aiOverlay.zoneTop, title: "Zone top", color: "#d6a34a", lineStyle: LineStyle.Dashed },
            { price: aiOverlay.zoneBottom, title: "Zone bottom", color: "#d6a34a", lineStyle: LineStyle.Dashed },
            { price: aiOverlay.sweep.price, title: "Sweep", color: "#b889ff", lineStyle: LineStyle.Dotted },
            { price: aiOverlay.bos.price, title: "BOS", color: "#8df2bd", lineStyle: LineStyle.Dotted }
          ]
        : [])
    ];

    priceLinesRef.current = lines.map((line) =>
      series.createPriceLine({
        price: line.price,
        color: line.color,
        lineWidth: 2,
        lineStyle: line.lineStyle,
        axisLabelVisible: true,
        title: line.title
      })
    );
  }

  function updateLatestCandle(tick: { price: number; time: number }, selectedTimeframe: Timeframe) {
    const bucket = Math.floor(tick.time / timeframeSeconds[selectedTimeframe]) * timeframeSeconds[selectedTimeframe];
    const time = bucket as UTCTimestamp;
    const candles = [...candlesRef.current];
    const volumes = [...volumesRef.current];
    const last = candles.at(-1);

    if (!last || Number(last.time) < bucket) {
      candlesRef.current = candles
        .concat({
          time,
          open: tick.price,
          high: tick.price,
          low: tick.price,
          close: tick.price
        })
        .slice(-650);
      volumesRef.current = volumes
        .concat({
          time,
          value: Math.round(40 + Math.random() * 120),
          color: "rgba(154, 170, 162, 0.28)"
        })
        .slice(-650);
      return;
    }

    candles[candles.length - 1] = {
      ...last,
      high: Math.max(last.high, tick.price),
      low: Math.min(last.low, tick.price),
      close: tick.price
    };
    candlesRef.current = candles;
  }

  return (
    <section className="chart-panel" aria-label="Realtime XAUUSD chart">
      <div className="chart-toolbar">
        <div>
          <p className="eyebrow">Realtime market view</p>
          <h2>XAUUSD chart</h2>
        </div>

        <div className="chart-actions">
          <div className={`chart-status ${chartStatus}`}>
            {chartStatus === "live" ? <Wifi size={15} /> : <WifiOff size={15} />}
            {statusLabel}
          </div>
          <div className="timeframe-tabs" aria-label="Chart timeframe">
            {(["M1", "M5", "M15"] as Timeframe[]).map((item) => (
              <button className={timeframe === item ? "selected" : ""} key={item} onClick={() => setTimeframe(item)} type="button">
                {item}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="indicator-row">
        <button className={showEma ? "selected" : ""} onClick={() => setShowEma((value) => !value)} type="button">
          <LineChart size={15} />
          EMA 20
        </button>
        <button className={showSma ? "selected" : ""} onClick={() => setShowSma((value) => !value)} type="button">
          <Activity size={15} />
          SMA 50
        </button>
        <button className={showVolume ? "selected" : ""} onClick={() => setShowVolume((value) => !value)} type="button">
          <BarChart3 size={15} />
          Volume
        </button>
        <button className={showAiMarkers ? "selected" : ""} onClick={() => setShowAiMarkers((value) => !value)} type="button">
          <MapPin size={15} />
          AI marks
        </button>
        <button className={showTradeOverlay ? "selected" : ""} onClick={() => setShowTradeOverlay((value) => !value)} type="button">
          <Target size={15} />
          Trade
        </button>
        <button className={showDrawings ? "selected" : ""} onClick={() => setShowDrawings((value) => !value)} type="button">
          <Boxes size={15} />
          Drawings
        </button>
        <span>
          Last {lastPrice ? lastPrice.toFixed(2) : "waiting"} · Spread {spread ? spread.toFixed(2) : "unknown"}
        </span>
        <RefreshCw size={15} />
      </div>

      <div className="drawing-row" aria-label="Drawing tools">
        {drawingTools.map((tool) => (
          <button className={drawingMode === tool.id ? "selected" : ""} key={tool.id} onClick={() => setDrawingMode(tool.id)} type="button">
            {tool.icon}
            {tool.label}
          </button>
        ))}
        <p>{aiOverlay?.thesis ?? "AI is waiting for enough candles to form a thesis."}</p>
      </div>

      <div className="chart-canvas-wrap">
        <div className="chart-canvas" ref={containerRef} />
        {showDrawings && aiOverlay ? <ChartDomOverlay mode={drawingMode} overlay={aiOverlay} /> : null}
      </div>
    </section>
  );
}

async function loadInitialCandles(timeframe: Timeframe): Promise<{
  candles: CandlestickData[];
  volumes: HistogramData[];
  source: "live" | "simulator";
}> {
  try {
    const response = await fetch(`/api/candles?symbol=XAUUSD&timeframe=${timeframe}&limit=500`);
    if (!response.ok) {
      throw new Error("candles_offline");
    }
    const payload = (await response.json()) as { candles: BridgeCandle[] };
    const candles = payload.candles.map(toChartCandle);
    return {
      candles,
      volumes: payload.candles.map(toVolume),
      source: "live"
    };
  } catch {
    const candles = generateSimulatorCandles(timeframe);
    return {
      candles,
      volumes: candles.map((item) => ({
        time: item.time,
        value: Math.round(80 + Math.random() * 140),
        color: item.close >= item.open ? "rgba(24, 160, 88, 0.28)" : "rgba(217, 75, 75, 0.28)"
      })),
      source: "simulator"
    };
  }
}

async function loadLatestTick(fallbackPrice: number): Promise<{ price: number; spread: number | null; time: number; source: "live" | "simulator" }> {
  try {
    const response = await fetch("/api/ticks?symbol=XAUUSD&limit=1");
    if (!response.ok) {
      throw new Error("ticks_offline");
    }
    const payload = (await response.json()) as { ticks: BridgeTick[] };
    const tick = payload.ticks.at(-1);
    if (!tick) {
      throw new Error("empty_tick");
    }
    const price = tick.last > 0 ? tick.last : midpoint(tick.bid, tick.ask);
    return {
      price,
      spread: Math.abs(tick.ask - tick.bid),
      time: tick.time,
      source: "live"
    };
  } catch {
    const move = (Math.random() - 0.5) * 0.9;
    return {
      price: Math.max(1, fallbackPrice + move),
      spread: 0.18 + Math.random() * 0.18,
      time: Math.floor(Date.now() / 1000),
      source: "simulator"
    };
  }
}

function toChartCandle(candle: BridgeCandle): CandlestickData {
  return {
    time: candle.time as UTCTimestamp,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close
  };
}

function toVolume(candle: BridgeCandle): HistogramData {
  return {
    time: candle.time as UTCTimestamp,
    value: candle.volume,
    color: candle.close >= candle.open ? "rgba(24, 160, 88, 0.28)" : "rgba(217, 75, 75, 0.28)"
  };
}

function ema(candles: CandlestickData[], period: number): LineData[] {
  const multiplier = 2 / (period + 1);
  let previous: number | null = null;
  return candles.map((candle) => {
    previous = previous === null ? candle.close : (candle.close - previous) * multiplier + previous;
    return {
      time: candle.time,
      value: previous
    };
  });
}

function sma(candles: CandlestickData[], period: number): LineData[] {
  return candles
    .map((candle, index) => {
      if (index < period - 1) {
        return null;
      }
      const slice = candles.slice(index - period + 1, index + 1);
      return {
        time: candle.time,
        value: slice.reduce((total, item) => total + item.close, 0) / period
      };
    })
    .filter((item): item is LineData => item !== null);
}

function buildAiOverlay(candles: CandlestickData[]): AiOverlay | null {
  if (candles.length < 70) {
    return null;
  }

  const recent = candles.slice(-70);
  const swingLow = recent.reduce((lowest, candle) => (candle.low < lowest.low ? candle : lowest), recent[0]);
  const swingHigh = recent.reduce((highest, candle) => (candle.high > highest.high ? candle : highest), recent[0]);
  const last = candles.at(-1);
  const previous = candles.at(-12) ?? candles.at(-2);

  if (!last || !previous) {
    return null;
  }

  const isBuy = last.close >= previous.close;
  const risk = Math.max((swingHigh.high - swingLow.low) * 0.22, 1.2);
  const entry = last.close;

  if (isBuy) {
    const stopLoss = Math.min(swingLow.low, entry - risk);
    return {
      bias: "reversal_buy",
      sweep: { time: swingLow.time as UTCTimestamp, price: swingLow.low, label: "Sweep low" },
      bos: { time: swingHigh.time as UTCTimestamp, price: swingHigh.high, label: "BOS high" },
      entry,
      stopLoss,
      takeProfitOne: entry + risk * 1.4,
      takeProfitTwo: entry + risk * 2.4,
      invalidation: stopLoss - risk * 0.25,
      zoneTop: entry + risk * 0.25,
      zoneBottom: entry - risk * 0.35,
      thesis: "AI sees reversal thesis forming: sweep low, reclaim attempt, and bullish pressure into possible BOS."
    };
  }

  const stopLoss = Math.max(swingHigh.high, entry + risk);
  return {
    bias: "reversal_sell",
    sweep: { time: swingHigh.time as UTCTimestamp, price: swingHigh.high, label: "Sweep high" },
    bos: { time: swingLow.time as UTCTimestamp, price: swingLow.low, label: "BOS low" },
    entry,
    stopLoss,
    takeProfitOne: entry - risk * 1.4,
    takeProfitTwo: entry - risk * 2.4,
    invalidation: stopLoss + risk * 0.25,
    zoneTop: entry + risk * 0.35,
    zoneBottom: entry - risk * 0.25,
    thesis: "AI sees reversal thesis forming: sweep high, rejection attempt, and bearish pressure into possible BOS."
  };
}

function overlayMarkers(overlay: AiOverlay): SeriesMarker<Time>[] {
  const entryShape = overlay.bias === "reversal_buy" ? "arrowUp" : "arrowDown";
  return [
    {
      time: overlay.sweep.time,
      position: "atPriceMiddle",
      price: overlay.sweep.price,
      color: "#b889ff",
      shape: "circle",
      text: overlay.sweep.label,
      size: 1.3
    },
    {
      time: overlay.bos.time,
      position: "atPriceMiddle",
      price: overlay.bos.price,
      color: "#8df2bd",
      shape: "square",
      text: overlay.bos.label,
      size: 1.2
    },
    {
      time: Math.floor(Date.now() / 1000) as UTCTimestamp,
      position: "atPriceMiddle",
      price: overlay.entry,
      color: "#4ea1ff",
      shape: entryShape,
      text: "AI entry thesis",
      size: 1.6
    }
  ];
}

function ChartDomOverlay({ mode, overlay }: { mode: DrawingMode; overlay: AiOverlay }) {
  return (
    <div className="chart-dom-overlay" aria-hidden="true">
      <div className="zone-box" />
      <div className="trendline" />
      <div className="manual-level" />
      <div className="overlay-note">
        <Crosshair size={14} />
        {mode === "zone" ? "Zone tool" : mode === "trendline" ? "Trendline tool" : mode === "level" ? "Level tool" : "AI thesis"}
      </div>
      <div className="trade-label entry-label">ENTRY {overlay.entry.toFixed(2)}</div>
      <div className="trade-label sl-label">SL {overlay.stopLoss.toFixed(2)}</div>
      <div className="trade-label tp-label">TP {overlay.takeProfitOne.toFixed(2)}</div>
    </div>
  );
}

function midpoint(bid: number, ask: number) {
  if (bid > 0 && ask > 0) {
    return (bid + ask) / 2;
  }
  return bid || ask;
}

function generateSimulatorCandles(timeframe: Timeframe): CandlestickData[] {
  const seconds = timeframeSeconds[timeframe];
  const now = Math.floor(Date.now() / 1000 / seconds) * seconds;
  let price = 2335;

  return Array.from({ length: 260 }, (_, index) => {
    const open = price;
    const drift = Math.sin(index / 13) * 0.35 + (Math.random() - 0.5) * 1.1;
    const close = open + drift;
    const high = Math.max(open, close) + Math.random() * 0.9;
    const low = Math.min(open, close) - Math.random() * 0.9;
    price = close;

    return {
      time: (now - (260 - index) * seconds) as UTCTimestamp,
      open,
      high,
      low,
      close
    };
  });
}

const drawingTools: { id: DrawingMode; label: string; icon: React.ReactNode }[] = [
  { id: "none", label: "AI auto", icon: <Crosshair size={15} /> },
  { id: "level", label: "Level", icon: <Ruler size={15} /> },
  { id: "zone", label: "Zone", icon: <Boxes size={15} /> },
  { id: "trendline", label: "Trendline", icon: <TrendingUp size={15} /> }
];
