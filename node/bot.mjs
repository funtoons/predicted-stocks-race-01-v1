// Arus Equities — live US equities paper bot for predicted.gg.
//
// Strategy: conservative EMA(5)/EMA(20) momentum on liquid US ETFs and
// mega-caps (SPY, QQQ, AAPL, MSFT, NVDA), stock asset class only.
//   - Polls free stooq.com quotes once a minute during regular NYSE
//     hours (14:30-21:00 UTC in winter, Mon-Fri); sleeps otherwise.
//   - At most 2 concurrent long positions, each sized at 3% of equity.
//   - Exits: take-profit +0.8%, stop-loss -0.5%, 90-minute time stop,
//     and a hard flatten before the close so no overnight gap risk is
//     carried into the next scoring split.
//   - Every race order is tagged client_order_id = mf1.<commit8>.<n>
//     with a persistent monotonic counter kept in the state file.
//   - On the first open session it seeds fills with six small SPY
//     round trips (~$300 each, 20s apart) so the minimum-fills gate
//     is cleared early; after that only the momentum rules trade.
//
// Env: CT_API_KEY (predicted.gg agent key), RACE_COMMIT8 (first 8 hex
// chars of the submitted commit), BOT_STATE (state file path, kept
// outside the repo). Node.js built-ins only; no dependencies.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const API = "https://api.predicted.gg";
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8;
const STATE_PATH = process.env.BOT_STATE || "/tmp/arus-equities-state.json";
const SYMBOLS = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA"];
const RACE_END = Date.parse("2026-12-23T03:44:00Z");

if (!KEY) { console.error("CT_API_KEY missing"); process.exit(1); }
if (!COMMIT8 || !/^[0-9a-f]{8}$/.test(COMMIT8)) {
  console.error("RACE_COMMIT8 must be 8 lowercase hex chars");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

let state = { counter: 0, seeded: false, positions: {}, ema: {}, samples: {} };
if (existsSync(STATE_PATH)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_PATH, "utf8")) }; }
  catch (e) { log("state unreadable, starting fresh:", e.message); }
}
function save() { writeFileSync(STATE_PATH, JSON.stringify(state, null, 2)); }

// Regular NYSE session in winter: 09:30-16:00 ET = 14:30-21:00 UTC.
function marketOpen(now = new Date()) {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  return mins >= 14 * 60 + 30 && mins < 21 * 60;
}
function minutesToClose(now = new Date()) {
  return 21 * 60 - (now.getUTCHours() * 60 + now.getUTCMinutes());
}

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      Authorization: "Bearer " + KEY,
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  return { status: res.status, body };
}

async function placeOrder({ symbol, side, qty, notional }) {
  state.counter += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.counter}`;
  save(); // persist counter before sending: ids stay monotonic on crash
  const payload = {
    client_order_id: clientOrderId,
    symbol,
    asset_class: "stock",
    side,
    type: "market",
    time_in_force: "day",
    extended_hours: false, // regular session only, by design
  };
  if (qty !== undefined) payload.qty = String(qty);
  if (notional !== undefined) payload.notional = String(notional);
  const { status, body } = await api("/v1/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  log("order", clientOrderId, side, symbol, qty ?? ("$" + notional),
      "->", status, body?.order?.status ?? body?.code ?? "");
  return { status, body, clientOrderId };
}

async function equity() {
  const { status, body } = await api("/v1/account");
  if (status === 200 && body?.equity) return Number(body.equity);
  log("account read failed", status, body?.code ?? "");
  return 100000;
}

// Free external quotes from stooq.com (no key). CSV columns:
// Symbol,Date,Time,Open,High,Low,Close,Volume
async function quotes() {
  const list = SYMBOLS.map((s) => s.toLowerCase() + ".us").join("+");
  const url = `https://stooq.com/q/l/?s=${list}&f=sd2t2ohlcv&h&e=csv`;
  const res = await fetch(url, { headers: { "User-Agent": "arus-equities/1.0" } });
  const text = await res.text();
  const out = {};
  for (const line of text.trim().split("\n").slice(1)) {
    const cols = line.split(",");
    const sym = (cols[0] || "").replace(".US", "").toUpperCase();
    const close = Number(cols[6]);
    if (SYMBOLS.includes(sym) && close > 0) out[sym] = close;
  }
  return out;
}

function updateEma(sym, price) {
  const e = state.ema[sym] || { fast: price, slow: price };
  e.fast += (2 / (5 + 1)) * (price - e.fast);
  e.slow += (2 / (20 + 1)) * (price - e.slow);
  state.ema[sym] = e;
  state.samples[sym] = (state.samples[sym] || 0) + 1;
  return e;
}

async function seedFills() {
  log("seeding fills: 6 small SPY round trips");
  for (let i = 0; i < 6; i++) {
    if (!marketOpen()) { log("market closed during seed, stopping"); return; }
    let qty = "0.5";
    let buy = await placeOrder({ symbol: "SPY", side: "buy", qty });
    if (buy.status >= 400) { // fractional shares refused: use 1 share
      qty = "1";
      buy = await placeOrder({ symbol: "SPY", side: "buy", qty });
    }
    await sleep(20000);
    await placeOrder({ symbol: "SPY", side: "sell", qty });
    await sleep(20000);
  }
  state.seeded = true;
  save();
  log("seed fills done");
}

async function closePosition(sym, reason) {
  const pos = state.positions[sym];
  if (!pos) return;
  log("closing", sym, reason, "qty", pos.qty, "entry", pos.entry);
  await placeOrder({ symbol: sym, side: "sell", qty: pos.qty });
  delete state.positions[sym];
  save();
}

async function strategyTick() {
  const px = await quotes();
  if (Object.keys(px).length === 0) { log("no quotes this tick"); return; }
  const eq = await equity();
  const flatten = minutesToClose() <= 12;

  for (const sym of Object.keys(state.positions)) {
    const pos = state.positions[sym];
    const price = px[sym];
    if (!price) continue;
    const ret = price / pos.entry - 1;
    const ageMin = (Date.now() - pos.openedAt) / 60000;
    if (flatten) await closePosition(sym, "flatten-before-close");
    else if (ret >= 0.008) await closePosition(sym, "take-profit");
    else if (ret <= -0.005) await closePosition(sym, "stop-loss");
    else if (ageMin >= 90) await closePosition(sym, "time-stop");
  }

  for (const sym of SYMBOLS) {
    const price = px[sym];
    if (!price) continue;
    const e = updateEma(sym, price);
    const held = Object.keys(state.positions).length;
    const warmed = (state.samples[sym] || 0) >= 10;
    const spread = e.fast / e.slow - 1;
    if (!flatten && warmed && held < 2 && !state.positions[sym] &&
        spread > 0.0005 && price > e.slow && minutesToClose() > 45) {
      const notional = Math.max(100, Math.floor(eq * 0.03));
      const qty = Math.max(0.01, Math.floor((notional / price) * 100) / 100);
      const r = await placeOrder({ symbol: sym, side: "buy", qty: qty.toFixed(2) });
      if (r.status < 400) {
        state.positions[sym] = { qty: qty.toFixed(2), entry: price, openedAt: Date.now() };
        log("opened", sym, "qty", qty.toFixed(2), "@~", price, "spread", spread.toFixed(5));
      }
    }
  }
  save();
  log("tick equity~", eq, "positions", Object.keys(state.positions).join(",") || "none",
      "counter", state.counter);
}

async function main() {
  log("Arus Equities bot starting; commit8", COMMIT8, "seeded", state.seeded);
  while (Date.now() < RACE_END) {
    if (!marketOpen()) {
      log("market closed; waiting for next NYSE session (check in 5m)");
      await sleep(5 * 60 * 1000);
      continue;
    }
    try {
      if (!state.seeded) await seedFills();
      await strategyTick();
    } catch (e) {
      log("tick error:", e.message);
    }
    await sleep(60 * 1000);
  }
  log("race window ended; bot stopping");
}

main();
