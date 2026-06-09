from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from math import fsum
from time import time
from urllib.parse import parse_qs, unquote, urlparse

try:
    import MetaTrader5 as mt5
except ImportError as exc:
    raise SystemExit(
        "Install MetaTrader5 on the Windows/VPS machine: python -m pip install MetaTrader5"
    ) from exc


ORDERS_ENABLED = False
ORDER_TOKEN = ""
MAGIC_NUMBER = 20260605

TIMEFRAMES = {
    "M1": mt5.TIMEFRAME_M1,
    "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15,
    "M30": mt5.TIMEFRAME_M30,
    "H1": mt5.TIMEFRAME_H1,
    "H4": mt5.TIMEFRAME_H4,
    "D1": mt5.TIMEFRAME_D1,
}


def ensure_mt5() -> None:
    if not mt5.initialize():
        raise RuntimeError(f"mt5_initialize_failed:{mt5.last_error()}")


def market_snapshot(symbol: str) -> dict:
    ensure_mt5()
    info = mt5.symbol_info(symbol)
    if info is None:
        raise RuntimeError(f"symbol_not_found:{symbol}")
    if not info.visible and not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"symbol_select_failed:{symbol}")

    tick = mt5.symbol_info_tick(symbol)
    if tick is None:
        raise RuntimeError(f"tick_unavailable:{symbol}")

    point = float(info.point or fallback_point(symbol))
    rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_M15, 0, 64)
    rates = list(rates) if rates is not None else []
    bid = float(tick.bid)
    ask = float(tick.ask)
    spread_points = max(0.0, (ask - bid) / point)

    return {
        "symbol": symbol,
        "bid": bid,
        "ask": ask,
        "spread_points": round(spread_points, 2),
        "atr_points": round(atr_points(rates, point), 2) if rates else max(spread_points * 4, 1),
        "trend_score": trend_score(rates) if rates else 0.0,
        "volatility_score": volatility_score(rates, point, spread_points) if rates else 0.0,
        "session": "mt5_bridge",
        "news_risk": "unknown",
        "features": {
            "source": "mt5_bridge",
            "point": point,
            "digits": int(getattr(info, "digits", 0)),
            "rates_loaded": len(rates),
            "last_tick_time": int(getattr(tick, "time", 0)),
        },
    }


def account_state() -> dict:
    ensure_mt5()
    account = mt5.account_info()
    if account is None:
        raise RuntimeError(f"account_info_unavailable:{mt5.last_error()}")
    positions = mt5.positions_get()
    return {
        "login": int(getattr(account, "login", 0)),
        "server": str(getattr(account, "server", "")),
        "trade_mode": int(getattr(account, "trade_mode", -1)),
        "equity": float(account.equity),
        "balance": float(account.balance),
        "free_margin": float(account.margin_free),
        "daily_realized_pnl": 0.0,
        "open_risk_percent": 0.0,
        "open_positions": len(positions or []),
        "currency": str(getattr(account, "currency", "USD")),
    }


def candles(symbol: str, timeframe: str, limit: int) -> dict:
    ensure_mt5()
    symbol_info = ensure_symbol(symbol)
    mt5_timeframe = TIMEFRAMES.get(timeframe.upper())
    if mt5_timeframe is None:
        raise ValueError(f"invalid_timeframe:{timeframe}")

    bounded_limit = max(50, min(limit, 1500))
    rates = mt5.copy_rates_from_pos(symbol, mt5_timeframe, 0, bounded_limit)
    if rates is None:
        raise RuntimeError(f"rates_unavailable:{symbol}:{timeframe}:{mt5.last_error()}")

    point = float(symbol_info.point or fallback_point(symbol))
    return {
        "symbol": symbol.upper(),
        "timeframe": timeframe.upper(),
        "point": point,
        "candles": [
            {
                "time": int(rate["time"]),
                "open": float(rate["open"]),
                "high": float(rate["high"]),
                "low": float(rate["low"]),
                "close": float(rate["close"]),
                "volume": float(rate["tick_volume"]),
            }
            for rate in rates
        ],
    }


def ticks(symbol: str, limit: int) -> dict:
    ensure_mt5()
    ensure_symbol(symbol)
    bounded_limit = max(1, min(limit, 500))
    now = int(time())
    copied_ticks = mt5.copy_ticks_from(symbol, now - 3600, bounded_limit, mt5.COPY_TICKS_ALL)
    copied_ticks = list(copied_ticks) if copied_ticks is not None else []

    if not copied_ticks:
        tick = mt5.symbol_info_tick(symbol)
        if tick is None:
            raise RuntimeError(f"tick_unavailable:{symbol}")
        copied_ticks = [tick]

    return {
        "symbol": symbol.upper(),
        "ticks": [
            {
                "time": int(tick_value(tick, "time", 0)),
                "bid": float(tick_value(tick, "bid", 0.0)),
                "ask": float(tick_value(tick, "ask", 0.0)),
                "last": float(tick_value(tick, "last", 0.0)),
                "volume": float(tick_value(tick, "volume", 0.0)),
            }
            for tick in copied_ticks[-bounded_limit:]
        ],
    }


def place_order(payload: dict) -> dict:
    if not ORDERS_ENABLED:
        return {
            "accepted": False,
            "broker_order_id": None,
            "message": "orders_disabled:start bridge with --enable-orders to allow MT5 order_send",
            "filled_price": None,
            "raw": None,
        }

    ensure_mt5()
    symbol = require_string(payload, "symbol").upper()
    side = require_string(payload, "side").lower()
    if side not in {"buy", "sell"}:
        raise ValueError("invalid_side:expected_buy_or_sell")

    info = mt5.symbol_info(symbol)
    if info is None:
        raise RuntimeError(f"symbol_not_found:{symbol}")
    if not info.visible and not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"symbol_select_failed:{symbol}")

    tick = mt5.symbol_info_tick(symbol)
    if tick is None:
        raise RuntimeError(f"tick_unavailable:{symbol}")

    order_type = mt5.ORDER_TYPE_BUY if side == "buy" else mt5.ORDER_TYPE_SELL
    market_price = float(tick.ask if side == "buy" else tick.bid)
    stop_loss = float(payload["stop_loss"])
    take_profit = float(payload["take_profit"])
    volume = float(payload["volume"])
    validate_order_shape(side, market_price, stop_loss, take_profit, volume)

    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": volume,
        "type": order_type,
        "price": market_price,
        "sl": stop_loss,
        "tp": take_profit,
        "deviation": int(payload.get("deviation", 20)),
        "magic": MAGIC_NUMBER,
        "comment": str(payload.get("comment", "aries")),
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    result = mt5.order_send(request)
    if result is None:
        return {
            "accepted": False,
            "broker_order_id": None,
            "message": f"order_send_none:{mt5.last_error()}",
            "filled_price": None,
            "raw": request,
        }

    raw = result._asdict() if hasattr(result, "_asdict") else {"retcode": getattr(result, "retcode", None)}
    accepted = getattr(result, "retcode", None) == mt5.TRADE_RETCODE_DONE
    return {
        "accepted": accepted,
        "broker_order_id": str(getattr(result, "order", "")) if accepted else None,
        "message": f"retcode:{getattr(result, 'retcode', None)}",
        "filled_price": getattr(result, "price", None),
        "raw": raw,
    }


def ensure_symbol(symbol: str):
    info = mt5.symbol_info(symbol)
    if info is None:
        raise RuntimeError(f"symbol_not_found:{symbol}")
    if not info.visible and not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"symbol_select_failed:{symbol}")
    return info


def tick_value(tick, key: str, default):
    value = getattr(tick, key, None)
    if value is not None:
        return value
    names = getattr(getattr(tick, "dtype", None), "names", None)
    if names and key in names:
        return tick[key]
    return default


def atr_points(rates: list, point: float) -> float:
    true_ranges = []
    previous_close = None
    for rate in rates[-15:]:
        high = float(rate["high"])
        low = float(rate["low"])
        close = float(rate["close"])
        if previous_close is None:
            true_range = high - low
        else:
            true_range = max(high - low, abs(high - previous_close), abs(low - previous_close))
        true_ranges.append(true_range)
        previous_close = close
    return fsum(true_ranges) / len(true_ranges) / point if true_ranges else 0.0


def trend_score(rates: list) -> float:
    if len(rates) < 21:
        return 0.0
    closes = [float(rate["close"]) for rate in rates]
    fast = fsum(closes[-8:]) / 8
    slow = fsum(closes[-21:]) / 21
    recent_range = max(closes[-21:]) - min(closes[-21:])
    if recent_range <= 0:
        return 0.0
    return round(max(-1.0, min(1.0, (fast - slow) / recent_range * 3)), 4)


def volatility_score(rates: list, point: float, spread_points: float) -> float:
    current_atr = atr_points(rates, point)
    if current_atr <= 0:
        return 0.0
    spread_load = min(spread_points / max(current_atr, 1), 1.0)
    normalized_atr = min(current_atr / 500, 1.0)
    return round(max(0.0, min(1.0, normalized_atr * 0.8 + spread_load * 0.2)), 4)


def fallback_point(symbol: str) -> float:
    normalized = symbol.upper()
    if normalized.startswith("XAU"):
        return 0.01
    if "JPY" in normalized:
        return 0.001
    return 0.00001


def require_string(payload: dict, key: str) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value:
        raise ValueError(f"missing_string:{key}")
    return value


def validate_order_shape(side: str, price: float, stop_loss: float, take_profit: float, volume: float) -> None:
    if volume <= 0:
        raise ValueError("invalid_volume:must_be_positive")
    if side == "buy" and not (stop_loss < price < take_profit):
        raise ValueError("invalid_buy_bracket:expected_stop_loss_below_price_and_take_profit_above")
    if side == "sell" and not (take_profit < price < stop_loss):
        raise ValueError("invalid_sell_bracket:expected_take_profit_below_price_and_stop_loss_above")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        try:
            parsed_url = urlparse(self.path)
            path = parsed_url.path
            params = parse_qs(parsed_url.query)
            if path == "/health":
                self.respond(200, {"ok": True, "orders_enabled": ORDERS_ENABLED})
                return
            if path.startswith("/candles/"):
                symbol = unquote(path.removeprefix("/candles/"))
                timeframe = params.get("timeframe", ["M1"])[0]
                limit = int(params.get("limit", ["500"])[0])
                self.respond(200, candles(symbol, timeframe, limit))
                return
            if path.startswith("/ticks/"):
                symbol = unquote(path.removeprefix("/ticks/"))
                limit = int(params.get("limit", ["100"])[0])
                self.respond(200, ticks(symbol, limit))
                return
            if path.startswith("/market/"):
                symbol = unquote(path.removeprefix("/market/"))
                self.respond(200, market_snapshot(symbol))
                return
            if path == "/account":
                self.respond(200, account_state())
                return
            self.respond(404, {"error": "not_found"})
        except Exception as exc:
            self.respond(500, {"error": str(exc)})

    def do_POST(self) -> None:
        try:
            if urlparse(self.path).path != "/orders":
                self.respond(404, {"error": "not_found"})
                return
            if ORDER_TOKEN and self.headers.get("X-Aries-Order-Token") != ORDER_TOKEN:
                self.respond(401, {"error": "invalid_order_token"})
                return
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            self.respond(200, place_order(payload))
        except Exception as exc:
            self.respond(500, {"error": str(exc)})

    def respond(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    global ORDERS_ENABLED, ORDER_TOKEN, MAGIC_NUMBER

    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--enable-orders", action="store_true")
    parser.add_argument("--order-token", default="")
    parser.add_argument("--magic", type=int, default=MAGIC_NUMBER)
    args = parser.parse_args()

    ORDERS_ENABLED = args.enable_orders
    ORDER_TOKEN = args.order_token
    MAGIC_NUMBER = args.magic

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    order_state = "enabled" if ORDERS_ENABLED else "disabled"
    print(f"Aries MT5 bridge listening on http://{args.host}:{args.port} orders={order_state}")
    server.serve_forever()


if __name__ == "__main__":
    main()
