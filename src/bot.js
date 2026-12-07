#!/usr/bin/env node
/**
 * Radar Agent — entry point.
 * Wires: CoinGecko client -> MarketData cache -> Monitor loop (band diff +
 * subscriber alerts) + daily recap scheduler + Telegram long-polling.
 *
 * Run:  node src/bot.js        (needs TELEGRAM_BOT_TOKEN + COINGECKO_API_KEY)
 * Dry:  DRY_RUN=1 node src/bot.js   (outbound sends are logged, not sent)
 */
import { config } from './config.js';
import { CoinGecko } from './coingecko.js';
import { MarketData } from './market.js';
import { Store } from './store.js';
import { Monitor } from './monitor.js';
import { Telegram, dispatch } from './telegram.js';
import { handleUpdate } from './handler.js';

if (!config.telegramToken && !config.dryRun) {
  console.error('TELEGRAM_BOT_TOKEN is not set. Copy .env.example to .env and fill it in (or use DRY_RUN=1 / scripts/simulate.mjs for local testing).');
  process.exit(1);
}
if (!config.coingeckoKey) console.warn('[warn] COINGECKO_API_KEY not set — using the public CoinGecko API (slow rate limits).');

const store = new Store(config.dataDir);
const market = new MarketData(new CoinGecko(config.coingeckoKey));
const telegram = new Telegram(config.telegramToken || 'dry-run-token', { dryRun: config.dryRun });
const notify = (chatId, text) => telegram.sendMessage(chatId, text);
const monitor = new Monitor(market, store, notify);
const ctx = { market, store };

// Daily recap scheduler: check every minute, fire once per UTC day at RECAP_UTC.
const [recapH, recapM] = config.recapUtc.split(':').map(Number);
setInterval(async () => {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (now.getUTCHours() === recapH && now.getUTCMinutes() === recapM && store.state.lastRecapSentDate !== today) {
    store.state.lastRecapSentDate = today;
    store.save();
    try {
      const lines = await market.recapLines();
      const text = [`🌅 Daily recap — ${today} (deterministic, generated from CoinGecko data)`, ``, ...lines].join('\n');
      for (const chatId of store.state.subscribers) {
        try { await telegram.sendMessage(chatId, text); } catch (e) { console.error('recap send failed', chatId, e.message); }
      }
      console.log(`[recap] sent to ${store.state.subscribers.length} subscriber(s)`);
    } catch (e) { console.error('[recap] failed:', e.message); }
  }
}, 60 * 1000);

monitor.start(config.refreshMinutes);
console.log(`[radar-agent] polling Telegram (dryRun=${config.dryRun}), refresh every ${config.refreshMinutes} min, recap at ${config.recapUtc} UTC, ${store.state.subscribers.length} subscriber(s)`);

let offset = 0;
for (;;) {
  try {
    const updates = await telegram.getUpdates(offset, 30);
    for (const u of updates) {
      offset = u.update_id + 1;
      const actions = await handleUpdate(u, ctx).catch(e => { console.error('handler error:', e.message); return []; });
      await dispatch(actions, telegram).catch(e => console.error('dispatch error:', e.message));
    }
  } catch (e) {
    console.error('[poll] error:', e.message);
    await new Promise(r => setTimeout(r, 5000));
  }
}
