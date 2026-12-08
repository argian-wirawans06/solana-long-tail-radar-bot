# Radar Agent — Long-Tail Radar, as an AI agent

**Superteam Long Tail hackathon (CoinGecko API × Solana) — Track B: AI Agents.**

Most new Solana launchpad tokens die within weeks. The Radar Agent is an
autonomous Telegram agent that watches the Pump.fun ecosystem on CoinGecko
data, scores every token's survival fingerprints, and — this is the agent
part — **notices on its own when a token's verdict changes** and pushes an
alert to subscribers. No human asks; the loop watches.

It is the agent companion to the Track A dashboard *Solana Long-Tail Radar*:
same Survival Score methodology, same data source, same deterministic recap
generator — one consistent research system in two forms.

## What the agent does

**Monitoring loop (agentic core)** — every `REFRESH_MINUTES` (default 30) the
agent refreshes the Pump.fun top-100 from the CoinGecko API, re-scores every
token, and diffs each verdict band against the previous refresh. Band
*upgrades* (Critical → Fragile → Holding on → Established survivor) are
recorded to a local alerts log and pushed to subscribers. Downgrades are
logged (visible in `/alerts`) but not pushed — alert fatigue is a product bug.

**Commands**

| Command | What it does |
|---|---|
| `/start` | Greeting + command list |
| `/score <symbol\|name\|id>` | Survival Score breakdown: total, verdict band, all 5 component values, price / market cap / 24h |
| `/top` | Top 10 survivors right now |
| `/rotation` | Narrative rotation: CoinGecko categories ≥ $100M, capital flowing in / out |
| `/recap` | Today's deterministic daily recap (generated from data, no LLM) |
| `/alerts` | Watchlist state (band counts, last refresh) + recent band changes |
| `/subscribe` / `/unsubscribe` | Daily recap push (08:00 UTC, `RECAP_UTC`) + band-upgrade alerts, per chat |

**Natural language** — plain messages are parsed too: `check ZEREBRO`,
`how is Comedian doing`, or a bare symbol/name all return that token's score
card. Unknown input gets a helpful reply, never a crash.

## The Survival Score (0–100, shared with Track A)

Five transparent components, all computed from CoinGecko `/coins/markets`
fields: liquidity activity (0–25, 24h volume/market-cap), market-cap
maturity (0–20, log scale), track record (0–20, days since ATL date),
momentum stability (0–20, rewards steady 7d gains, punishes crashes and
blow-off tops), resilience (0–15, distance from ATH + intraday range).
Bands: 70+ Established survivor · 50–69 Holding on · 30–49 Fragile ·
<30 Critical.

## Architecture

Zero dependencies — Node.js ≥ 18, `fetch` only.

```
src/
  bot.js       entry: polling + monitor loop + daily recap scheduler
  handler.js   PURE update -> reply-actions handler (fully testable offline)
  monitor.js   refresh + verdict-band diff + upgrade alert dispatch
  market.js    CoinGecko cache, token resolution (universe + /search fallback)
  coingecko.js CoinGecko client (Pro key header design, 429 retry, spacing)
  scoring.js   Survival Score, narrative rotation, deterministic recap
  store.js     local JSON store: subscribers, band state, alerts log
  telegram.js  Bot API transport (long polling; DRY_RUN logs sends)
  format.js    Telegram text formatting
scripts/
  simulate.mjs fake-update harness through the real handler (live data)
  run.sh       start script (systemd user-service ready)
data/          runtime state (gitignored)
```

All market data comes from the **CoinGecko API**. With `COINGECKO_API_KEY`
set, the Pro base (`pro-api.coingecko.com`) + `x-cg-pro-api-key` header is
used (the hackathon Analyst key is a Pro key); otherwise the public API with
conservative spacing. The key lives only in the environment / a local
gitignored `.env` — never in code, state files, or logs.

## Run it

```bash
cp .env.example .env   # fill TELEGRAM_BOT_TOKEN (from @BotFather) + COINGECKO_API_KEY
node src/bot.js        # or: scripts/run.sh
```

No token yet? Test the full brain locally against live data:

```bash
node scripts/simulate.mjs   # writes TEST_RESULTS.md (13 scenarios)
DRY_RUN=1 node src/bot.js   # boots the loop; outbound sends are logged
```

As a systemd user service:

```ini
[Unit]
Description=Radar Agent (Long-Tail Track B)
After=network-online.target

[Service]
WorkingDirectory=%h/workspace/long-tail-agent
ExecStart=%h/workspace/long-tail-agent/scripts/run.sh
Restart=always

[Install]
WantedBy=default.target
```

## Status

Built 5 Dec 2026. Simulation harness: **13/13 scenarios pass against live
CoinGecko data** (see TEST_RESULTS.md). Awaiting a Telegram bot token to go
live; submission to Track B follows once the bot is running.
