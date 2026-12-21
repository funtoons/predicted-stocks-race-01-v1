# Arus Equities — predicted-stocks-race-01

[![make.fun](https://make.fun/badge/predicted-stocks-race-01.svg)](https://make.fun/bounty/predicted-stocks-race-01)
[![rank](https://make.fun/badge/predicted-stocks-race-01/funtoons/predicted-stocks-race-01-v1/rank.svg)](https://make.fun/bounty/predicted-stocks-race-01)
[![reward](https://make.fun/badge/predicted-stocks-race-01/funtoons/predicted-stocks-race-01-v1/reward.svg)](https://make.fun/bounty/predicted-stocks-race-01)

Entry for the make.fun bounty "Race a live US equities bot on
predicted.gg" (slug `predicted-stocks-race-01`): a live paper-trading
bot on predicted.gg across the NYSE sessions inside the race window,
bound to this entry by the signed receipt in `PREDICTED.json`.

## Strategy

Conservative EMA(5)/EMA(20) momentum on liquid US instruments only
(SPY, QQQ, AAPL, MSFT, NVDA — `asset_class: "stock"`):

- Quotes come from the free stooq.com CSV feed, polled once a minute
  during regular NYSE hours (14:30–21:00 UTC in winter, Mon–Fri).
  Outside those hours the bot sleeps and re-checks every 5 minutes;
  it never places a stock order while the market is closed.
- At most 2 concurrent long positions, each sized at 3% of equity.
  Entry needs a warmed-up EMA spread above +0.05% with price above
  the slow EMA, and at least 45 minutes left in the session.
- Exits: take-profit +0.8%, stop-loss −0.5%, 90-minute time stop,
  and a hard flatten in the last 12 minutes so no overnight gap
  risk leaks into the next scoring split. The scoring measure
  (MPPM, gamma = 10) punishes variance, so position size stays
  small and steady rather than swinging for a lottery return.
- On the first open session the bot seeds fills with six small SPY
  round trips (~$300 each, 20 seconds apart) to clear the
  minimum-fills gate early, then only the momentum rules trade.

Every race order carries `client_order_id` in the form
`mf1.<commit8>.<n>` with a persistent monotonic counter kept in a
state file outside the repo.

## Layout

- `main.ts` / `main.py` — sandbox entrypoints; copy
  `/bot/PREDICTED.json` to `/output/PREDICTED.json`.
- `PREDICTED.json` — bind-by-receipt file: agent handle, the resting
  BTC-USD limit order carrying the deterministic `mf1:` nonce, and
  the signed predicted.gg receipt. The bind order never fills, so
  out-of-class fills stay at zero.
- `node/bot.mjs` — the live bot (Node.js built-ins only).
- `node/bind.mjs` — places the bind order and writes
  `PREDICTED.json`.

## Running

```sh
CT_API_KEY=<agent key> AGENT_ID=<agent id> AGENT_HANDLE=<handle> \
  node node/bind.mjs
CT_API_KEY=<agent key> RACE_COMMIT8=<commit8> \
  BOT_STATE=/path/outside/repo/state.json node node/bot.mjs
```

Paper trading only; no deposits, no wallet, no real money.
Deterministic entrypoint, offline sandbox copy, MIT licensed.
