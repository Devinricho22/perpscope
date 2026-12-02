"use strict";
/* PerpScope engine — LMSR prediction market + risk-railed agent.
   Pure logic, no DOM. Runs in the browser and in Node (self-test). */

// ---------- LMSR market maker ----------
// Cost function C(q) = b * ln(exp(qYes/b) + exp(qNo/b)); share prices are
// its gradient. Winning shares pay 1.00 pUSD at resolution; the market
// maker's worst-case loss is bounded by b * ln(2).
function lmsrCost(b, qYes, qNo) {
  const m = Math.max(qYes, qNo);
  return m + b * Math.log(Math.exp((qYes - m) / b) + Math.exp((qNo - m) / b));
}
function lmsrPrices(b, qYes, qNo) {
  const eY = Math.exp(qYes / b), eN = Math.exp(qNo / b);
  return { yes: eY / (eY + eN), no: eN / (eY + eN) };
}
function lmsrCostToBuy(b, qYes, qNo, side, shares) {
  const before = lmsrCost(b, qYes, qNo);
  const after = side === "YES" ? lmsrCost(b, qYes + shares, qNo)
                               : lmsrCost(b, qYes, qNo + shares);
  return after - before;
}

// ---------- Agent: momentum fair-value + risk rails ----------
// Fair value from dual-MA momentum mapped through a logistic curve; the
// agent trades only when its fair value disagrees with the market price
// by more than the edge threshold, and every order passes the rails.
const RAILS = {
  maxPositionFrac: 0.10,  // of bankroll, per market position
  maxTradeFrac: 0.05,     // of bankroll, per single trade
  minEdge: 0.05,          // min |fair - market| to act
  cooldownMs: 20000,
  maxTradesPerHour: 12,
};

function movingAverage(xs, w) {
  if (xs.length < w) return null;
  let s = 0;
  for (let i = xs.length - w; i < xs.length; i++) s += xs[i];
  return s / w;
}

function fairValue(prices) {
  const fast = movingAverage(prices, 5), slow = movingAverage(prices, 20);
  if (fast === null || slow === null || slow === 0) return null;
  const mom = (fast - slow) / slow;              // e.g. +0.002 = +0.2%
  const p = 1 / (1 + Math.exp(-mom * 900));      // logistic squash to (0,1)
  return Math.min(0.97, Math.max(0.03, p));
}

function agentDecide({ prices, marketYes, bankroll, positionValue, lastTradeTs, tradesThisHour, now }) {
  const fv = fairValue(prices);
  if (fv === null) return { action: "HOLD", reason: "warming up price history" };
  if (now - lastTradeTs < RAILS.cooldownMs) return { action: "HOLD", reason: "cooldown" };
  if (tradesThisHour >= RAILS.maxTradesPerHour) return { action: "HOLD", reason: "hourly trade cap" };
  const edge = fv - marketYes;
  if (Math.abs(edge) < RAILS.minEdge) return { action: "HOLD", reason: `edge ${edge.toFixed(3)} below threshold`, fair: fv };
  const side = edge > 0 ? "YES" : "NO";
  const headroom = bankroll * RAILS.maxPositionFrac - positionValue;
  const budget = Math.min(bankroll * RAILS.maxTradeFrac, headroom);
  if (budget <= 1) return { action: "HOLD", reason: "position cap reached", fair: fv };
  return { action: "BUY", side, budget, fair: fv, edge,
           reason: `fair ${(fv * 100).toFixed(1)}% vs market ${(marketYes * 100).toFixed(1)}% — edge ${(edge * 100).toFixed(1)} pts` };
}

if (typeof module !== "undefined") module.exports = { lmsrCost, lmsrPrices, lmsrCostToBuy, fairValue, agentDecide, RAILS };
