"use strict";
/* PerpScope app — wires the engine to the UI.
   Rounds: 5-minute binary markets "SOL above strike at expiry?".
   Strike = live price when the round opens. Settlement pays 1 pUSD per
   winning share from the LMSR pool accounting (paper). */
const $ = (id) => document.getElementById(id);
const B = 100;                 // LMSR liquidity parameter
const ROUND_MS = 5 * 60 * 1000;
const START_BANK = 1000;

let S = JSON.parse(localStorage.getItem("perpscope") || "null") || {
  bankroll: START_BANK, rounds: 0, pnl: 0, settlements: [],
};
let M = null;                  // current market
let prices = [];               // recent SOL prices (agent history)
let livePrice = null, lastPrice = null, feedLive = false;
let agent = { on: false, lastTradeTs: 0, trades: [] };
let agentLines = [];

function save() { localStorage.setItem("perpscope", JSON.stringify(S)); }
function fmt(n, d = 2) { return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }

function newMarket() {
  const strike = livePrice;
  M = { strike, endsAt: Date.now() + ROUND_MS, qYes: 0, qNo: 0,
        posYes: 0, posNo: 0, spent: 0, id: (S.rounds + 1) };
  $("question").textContent = `Will SOL close above $${fmt(strike)} in 5 minutes?`;
  render();
}

function buy(side, amount, who) {
  // Solve shares for a given spend under LMSR by bisection.
  const p = lmsrPrices(B, M.qYes, M.qNo)[side.toLowerCase()];
  let lo = 0, hi = amount / Math.max(p, 0.01) * 2 + 10;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    (lmsrCostToBuy(B, M.qYes, M.qNo, side, mid) <= amount) ? lo = mid : hi = mid;
  }
  const shares = lo, cost = lmsrCostToBuy(B, M.qYes, M.qNo, side, shares);
  if (shares < 0.01 || cost > S.bankroll) return null;
  S.bankroll -= cost; M.spent += cost;
  if (side === "YES") { M.qYes += shares; M.posYes += shares; }
  else { M.qNo += shares; M.posNo += shares; }
  save(); render();
  return { shares, cost, who };
}

function settle() {
  const finalPrice = livePrice;
  const yesWon = finalPrice > M.strike;
  const payout = yesWon ? M.posYes : M.posNo;
  S.bankroll += payout;
  const net = payout - M.spent;
  S.pnl += net; S.rounds += 1;
  S.settlements.unshift(`Round #${M.id}: strike $${fmt(M.strike)} → final $${fmt(finalPrice)} — ${yesWon ? "YES" : "NO"} won. Spent ${fmt(M.spent)}, payout ${fmt(payout)}, net ${net >= 0 ? "+" : ""}${fmt(net)} pUSD.`);
  S.settlements = S.settlements.slice(0, 12);
  save();
  logAgent(`Round #${M.id} settled: ${yesWon ? "YES" : "NO"} won @ $${fmt(finalPrice)} (net ${net >= 0 ? "+" : ""}${fmt(net)}).`);
  newMarket();
}

function render() {
  if (!M) return;
  const pr = lmsrPrices(B, M.qYes, M.qNo);
  $("pYes").textContent = (pr.yes * 100).toFixed(1) + "¢";
  $("pNo").textContent = (pr.no * 100).toFixed(1) + "¢";
  $("barYes").style.width = (pr.yes * 100) + "%";
  $("barNo").style.width = (pr.no * 100) + "%";
  $("bankroll").textContent = fmt(S.bankroll) + " pUSD";
  $("posYes").textContent = fmt(M.posYes);
  $("posNo").textContent = fmt(M.posNo);
  $("rounds").textContent = S.rounds;
  $("pnl").textContent = (S.pnl >= 0 ? "+" : "") + fmt(S.pnl) + " pUSD";
  $("settleLog").textContent = S.settlements.length ? S.settlements.join("\n") : "No rounds settled yet.";
  const amt = parseFloat($("amount").value) || 0;
  if (amt > 0) {
    const cy = lmsrCostToBuy(B, M.qYes, M.qNo, "YES", amt / Math.max(pr.yes, 0.01));
    $("quote").textContent = `~${fmt(amt / Math.max(pr.yes, 0.01))} YES shares ≈ ${fmt(cy)} pUSD at current price (final cost set by LMSR on buy).`;
  }
}

function logAgent(line) {
  agentLines.unshift(new Date().toLocaleTimeString("en-GB") + "  " + line);
  agentLines = agentLines.slice(0, 30);
  $("agentLog").textContent = agentLines.join("\n");
}

function agentTick() {
  if (!agent.on || !M || livePrice === null) return;
  const pr = lmsrPrices(B, M.qYes, M.qNo);
  const posVal = M.posYes * pr.yes + M.posNo * pr.no;
  const hourAgo = Date.now() - 3600e3;
  agent.trades = agent.trades.filter((t) => t > hourAgo);
  const d = agentDecide({ prices, marketYes: pr.yes, bankroll: S.bankroll,
    positionValue: posVal, lastTradeTs: agent.lastTradeTs,
    tradesThisHour: agent.trades.length, now: Date.now() });
  if (d.action === "BUY") {
    const r = buy(d.side, Math.min(d.budget, S.bankroll), "agent");
    if (r) {
      agent.lastTradeTs = Date.now(); agent.trades.push(Date.now());
      logAgent(`BUY ${d.side} ${fmt(r.shares)} shares for ${fmt(r.cost)} pUSD — ${d.reason}`);
    }
  } else if (d.fair !== undefined || Math.random() < 0.25) {
    logAgent(`HOLD — ${d.reason}`);
  }
}

// ---------- Feeds ----------
async function pollPrice() {
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
    const j = await r.json();
    if (j && j.solana && j.solana.usd) { livePrice = j.solana.usd; feedLive = true; }
  } catch (e) { /* fall through to simulation */ }
  if (!feedLive) {  // simulated fallback so the demo never stalls
    if (livePrice === null) livePrice = 180 + Math.random() * 10;
    livePrice *= 1 + (Math.random() - 0.5) * 0.0015;
  }
  $("feedBadge").textContent = feedLive ? "live · CoinGecko" : "simulated feed";
  $("feedBadge").className = "badge" + (feedLive ? " live" : "");
  if (lastPrice !== null) $("price").className = "price " + (livePrice >= lastPrice ? "up" : "down");
  lastPrice = livePrice;
  $("price").textContent = "$" + fmt(livePrice);
  prices.push(livePrice); prices = prices.slice(-60);
  if (!M) newMarket();
  agentTick();
}

async function pollSlot() {
  try {
    const r = await fetch("https://api.devnet.solana.com", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }) });
    const j = await r.json();
    if (j && j.result) $("slot").textContent = "#" + j.result.toLocaleString("en-US");
  } catch (e) { /* devnet unreachable: leave as-is */ }
}

setInterval(() => {
  if (!M) return;
  const left = M.endsAt - Date.now();
  if (left <= 0) { settle(); return; }
  $("countdown").textContent = "settles in " + Math.floor(left / 60000) + ":" +
    String(Math.floor(left / 1000) % 60).padStart(2, "0");
}, 500);

$("buyYes").onclick = () => { const a = parseFloat($("amount").value) || 0; if (a > 0 && a <= S.bankroll) buy("YES", a, "user"); };
$("buyNo").onclick = () => { const a = parseFloat($("amount").value) || 0; if (a > 0 && a <= S.bankroll) buy("NO", a, "user"); };
$("amount").oninput = render;
$("reset").onclick = () => { S = { bankroll: START_BANK, rounds: 0, pnl: 0, settlements: [] }; save(); if (M) { M.posYes = M.posNo = M.spent = 0; } render(); };
$("agentToggle").onclick = () => {
  agent.on = !agent.on;
  $("agentToggle").textContent = agent.on ? "Stop agent" : "Start agent";
  $("agentBadge").textContent = agent.on ? "running" : "off";
  $("agentBadge").className = "badge" + (agent.on ? " live" : "");
  logAgent(agent.on ? "Agent started." : "Agent stopped.");
};

pollPrice(); pollSlot();
setInterval(pollPrice, 12000);
setInterval(pollSlot, 30000);
render();
