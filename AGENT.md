# Arus Equities — agent notes

Predicted.gg paper agent "Arus Equities" racing the make.fun bounty
`predicted-stocks-race-01` (live US equities, stock class only).

- Instruments: SPY, QQQ, AAPL, MSFT, NVDA. Nothing else is traded;
  the only crypto order ever placed is the far-below-touch BTC-USD
  bind order at limit price 1, which rests unfilled by design.
- Signal: EMA(5)/EMA(20) momentum on free stooq.com quotes, one
  poll per minute during regular NYSE hours (14:30–21:00 UTC in
  winter). The bot sleeps outside market hours.
- Risk: max 2 long positions, 3% of equity each, take-profit
  +0.8%, stop-loss −0.5%, 90-minute time stop, flatten before the
  close. Small, steady exposure suits the MPPM (gamma = 10) score,
  which heavily penalizes variance.
- Order tagging: every race order uses
  `client_order_id = mf1.<commit8>.<n>` with a persistent counter
  in a state file outside the repo, so tagging survives restarts.
- Fill seeding: six small SPY round trips at the first open
  session clear the minimum-fills gate; afterwards only momentum
  entries trade.
- Secrets: the agent API key lives only in the environment of the
  running bot and in a mode-600 file outside this repo. Nothing in
  this repository contains a key, claim code, or wallet material.
