# PerpScope — Solana Prediction Market Terminal + Agent

A working prediction-market terminal built for the **Solana Perps &
Prediction Markets Hackathon** (Solana Foundation).

## What it does
- **Live binary prediction markets on SOL/USD.** Every 5 minutes a new round
  opens: "Will SOL close above $strike?" where the strike is the live price
  at round open. Rounds settle automatically against the live feed.
- **A real LMSR market maker** (logarithmic market scoring rule) prices YES/NO
  shares continuously — prices are the gradient of the LMSR cost function,
  the maker's worst-case loss is bounded, and winning shares pay 1.00 at
  settlement. This is the same family of mechanism used by production
  prediction markets, implemented from scratch in `engine.js`.
- **A risk-railed trading agent.** A dual-MA momentum model estimates a fair
  probability (logistic squash); the agent trades only when its fair value
  disagrees with the market by >= 5 points, and every order passes hard rails:
  <=10% of bankroll per position, <=5% per trade, 20s cooldown, <=12
  trades/hour. Every decision — trade or hold, with its reason — is written
  to the on-screen audit log.
- **Solana anchoring.** The terminal reads the live Solana **devnet slot**
  from the public RPC and timestamps each round against it; prices come from
  the CoinGecko public API with an automatic simulated-feed fallback so the
  demo never stalls.

Paper trading only (pUSD) — no real funds, no wallet signatures.

## Run it
Open `index.html` in a browser (or serve the folder statically). No build
step, no keys, no `.env`.

## Files
- `engine.js` — LMSR math + agent decision core (pure, unit-tested in Node).
- `app.js` — rounds, settlement, portfolio, feeds, UI wiring.
- `index.html` — the terminal.

## Roadmap
- Settle rounds with Solana devnet Memo transactions carrying the round
  result hash, and mirror positions as devnet token balances.
- pm-AMM quoting as an alternative market maker next to LMSR.
