# BUILD LOG — Radar Agent (Long Tail Track B)

## 2026-12-08 — daily recap moved to 08:00 UTC

Ren's call: the recap previously fired at 01:00 UTC (= 08:00 WIB), which
read as a Jakarta-local schedule. The product is global-facing, so the
recap now fires at **08:00 UTC**.

- `src/config.js` — `RECAP_UTC` default `01:00` → `08:00` (scheduler in
  `bot.js` already compares `getUTCHours()/getUTCMinutes()`, so no logic
  change was needed).
- `.env` / `.env.example` — `RECAP_UTC=08:00`.
- `README.md` — /subscribe row now states 08:00 UTC explicitly.
- `data/state.json` — `lastRecapSentDate` reset to null on restart day:
  the old 01:00 UTC fire had already marked 2026-12-08 as sent, which
  would have suppressed the first 08:00 UTC recap until the next day
  (0 subscribers, so no duplicate-send risk).

## 2026-12-05 — bare /score UX fix (top-survivor card instead of usage line)

Confirmed by Ren's screenshot: tapping `/score` from the Telegram command
menu sends the command with NO argument, and the bot only replied with a
usage line — Ren concluded "/score doesn't work".

- `handler.js` — bare `/score` now replies in one message: header
  `🔎 No token picked — here's today's top survivor:`, the full scoreCard
  of the current #1 token from the market cache (`market.top(1)`), and the
  hint `Want another? Send /score <symbol> — e.g. /score MOODENG`. Usage
  text remains only as the fallback when there is no market data at all.
- `/score <arg>` and the natural-language "check X" path are unchanged.
  Bare `/top` and `/rotation` were checked — they already work with no
  argument, so they were not touched.
- `scripts/simulate.mjs` — new scenario "bare /score shows top survivor
  card + hint" asserting the reply contains a score card (`/100`) and the
  hint line.
- Verified: `npm run simulate` — **14/14 PASS** against live CoinGecko data
  (transcript refreshed in TEST_RESULTS.md). Running bot process NOT
  restarted by this change; parent restarts it to pick up the new handler.

## 2026-12-05 — emoji pass on all bot messages (formatting only)

Ren's request ("tambahkan emoticon atraktif"). Surgical, presentation-only:
no logic, data, or factual wording changed; still plain text, no parse_mode.

- `format.js` — score card: 🛰️ header + 🎯 VERDICT in caps, component icons
  (💧 liquidity, 🏦 maturity, 📅 track record, 📈 momentum, 🛡️ resilience),
  💵 price, 💰 market cap, 🔊 volume. Top list: 🥇🥈🥉 medals for ranks 1–3,
  `📡 Data: CoinGecko · 🕒 refreshed …` footer. Rotation: 📥 Flowing IN /
  📤 Flowing OUT headers, 🟢/🔴 row dots by 24h sign.
- `handler.js` — HELP commands each get an icon (🔎 🏆 🔄 🌅 🔔 ✅ 🔕);
  START header 👋 🛰️; /alerts header 📡 + 🕒 last refresh + 🔔 changes;
  already-subscribed ℹ️; not-found 🔍; unknown command 🤔; fallback greeting 👋.
- `monitor.js` — upgrade push now `🚨 🎉 Band upgrade: … Score A ⬆️ B/100`.
- `scoring.js` — deterministic recap lines prefixed per type: 🌍 global,
  🔥 narrative rotation, 🌱 survival check, 🔍 trending (Solana-mover line
  left plain — no fitting icon assigned).
- Verified: `npm run simulate` — **13/13 PASS** against live CoinGecko data
  (transcript refreshed in TEST_RESULTS.md). Running bot process NOT
  restarted by this change; parent restarts it to pick up the new strings.

## 2026-12-05 — v1 build (complete, not yet live, not submitted)

**Decision:** companion agent to the Track A dashboard. Reuse, don't
reinvent: `src/scoring.js` is the Track A methodology copied verbatim in
logic (same 5 components, weights, verdict bands, rotation ≥$100M filter,
deterministic recap generator) so both entries tell one consistent story.
CoinGecko access follows the Track A Pro-key design (pro-api base +
`x-cg-pro-api-key` header, 429 retry, call spacing).

**Design choices**
- Zero dependencies (Node 24, global fetch). Telegram via Bot API long
  polling — no framework, no webhook/public URL needed.
- `handler.js` is pure: update in, reply actions out. Transport
  (`telegram.js`) only executes actions. This is what makes the whole bot
  testable without a bot token (`scripts/simulate.mjs`).
- Monitor diffs verdict bands per refresh against `data/state.json`;
  first refresh is baseline-only (no fake alerts from cold start).
  Upgrades are pushed to subscribers; downgrades logged only.
- Subscriptions + recap schedule are per-chat, stored locally; recap fires
  once per UTC day at `RECAP_UTC` (checked every minute, date-guarded).
- Token resolution: Pump.fun top-100 universe first; fallback CoinGecko
  `/search` → `/coins/markets?ids=` with an explicit "outside the tracked
  universe" note on the card.
- DRY_RUN=1 mode logs outbound sends; used for boot smoke tests.

**Testing (no Telegram token exists yet)**
- `node scripts/simulate.mjs` against LIVE CoinGecko data (key read at
  runtime from the Track A `.env` into process env only): **13/13 PASS** —
  baseline refresh (100 tokens), /start, /score ZEREBRO (78, Established
  survivor), /top, /rotation, /recap, NL "check AI Rig Complex" (75),
  gibberish handling, /subscribe, simulated band upgrade (seeded ZEREBRO
  one band low → monitor detected Holding on → Established survivor and
  dispatched the alert to the subscribed chat), /alerts, /unsubscribe.
  Full transcript: TEST_RESULTS.md.
- `DRY_RUN=1 node src/bot.js` boot smoke test: starts, warns correctly
  when no key/token present, polling loop runs clean.

**Security sweep**
- The CoinGecko key value was never written to any file in this workspace:
  the harness reads it from the Track A `.env` into the process
  environment only. Post-build grep sweep for the key value and for the
  `CG-` key prefix across the whole workspace: zero hits outside
  documentation prose (see sweep note below; re-run before any commit).
- `.env` and `data/` are gitignored. No repo created, nothing submitted —
  per instructions, submission happens in 2–3 days once a bot token exists
  and the bot is actually running.

**GMGN-style inline keyboard UI (2026-12-05)**
- Ren asked for a button-grid UI like @GMGN_sol_bot — buttons/navigation
  only; the bot stays analytics-only (no trading, no wallet features).
- Transport (`src/telegram.js`): `sendMessage` accepts `reply_markup`;
  new `editMessageText` + `answerCallbackQuery`; `getUpdates` now
  subscribes to `callback_query` as well as `message`; DRY_RUN logs all
  three outbound methods. `dispatch` handles the extended action model:
  `send` {markup?}, `edit` {messageId, markup?}, `answer` {callbackQueryId}.
- Handler (`src/handler.js`): every screen is now a shared view
  ({ text, markup }) — typed commands SEND it as a new message, button
  taps EDIT the current message into it. Menu map:
  `menu:home` (welcome + grid: Top 10 / Rotation / Recap / Alerts /
  Subscribe⇄Unsubscribe), `menu:top` (top-10 + tap-to-score buttons for
  the top 5 as `score:<SYMBOL>` + Refresh + Home), `menu:rotation`,
  `menu:recap`, `menu:alerts`, `menu:subscribe`, `menu:unsubscribe`,
  `score:<SYMBOL>` (score card + Top/Rotation/Home buttons). Every tap
  gets an `answerCallbackQuery` toast; unknown/stale callback data gets
  "⚠️ That button expired — /start for the menu" and never crashes.
  Typed-command and NL texts are byte-identical to before; score/top
  replies now also carry their button rows.
- Harness (`scripts/simulate.mjs`): new callback section drives
  /start → menu:top → score:<top symbol> → menu:home → menu:rotation →
  menu:subscribe → menu:unsubscribe → stale button, asserting edited
  texts and markups. **23/23 scenarios PASS** against live CoinGecko
  data (14 previous + 9 new). DRY_RUN boot smoke test clean.
  NOTE: the live bot process was NOT restarted for this change — it
  picks up buttons on the next restart.

**Known limits / next steps**
- Needs a real `TELEGRAM_BOT_TOKEN` (@BotFather) to go live; delivery paths
  (getUpdates/sendMessage) are coded and DRY_RUN-tested but not yet
  exercised against the real Telegram API.
- State is local JSON — fine for a single-instance bot; not multi-process safe.
- Recap/alert pushes depend on the process staying up (systemd unit in README).
