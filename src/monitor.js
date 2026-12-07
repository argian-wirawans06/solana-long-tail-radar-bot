/**
 * The agentic core: a monitoring loop that refreshes CoinGecko data on an
 * interval, diffs every tracked token's verdict band against the previous
 * refresh, records band changes to the alerts log, and notifies
 * subscribers about UPGRADES (Fragile -> Holding on -> Established
 * survivor). Downgrades are logged and visible via /alerts but not pushed
 * (alert fatigue is a product bug, not a feature).
 */
import { bandIndex } from './scoring.js';
import { bandEmoji } from './format.js';

export class Monitor {
  /**
   * @param market  MarketData service
   * @param store   Store
   * @param notify  async (chatId, text) => void — outbound sender (Telegram or a test stub)
   */
  constructor(market, store, notify) {
    this.market = market;
    this.store = store;
    this.notify = notify;
    this.timer = null;
  }

  /**
   * One refresh + diff cycle. Returns the list of band-change events
   * detected in this cycle (empty on the very first refresh, which only
   * establishes the baseline).
   */
  async refreshOnce() {
    const cache = await this.market.refresh();
    const prev = this.store.state.bands;
    const isBaseline = !this.store.state.lastRefresh;
    const events = [];

    for (const coin of cache.pump) {
      const verdict = coin._score.verdict;
      const old = prev[coin.id];
      if (old && old.band !== verdict) {
        const direction = bandIndex(verdict) > bandIndex(old.band) ? 'upgrade' : 'downgrade';
        events.push({
          ts: cache.fetchedAt,
          coinId: coin.id,
          symbol: coin.symbol.toUpperCase(),
          name: coin.name,
          from: old.band,
          to: verdict,
          direction,
          score: coin._score.total,
          prevScore: old.score,
        });
      }
      this.store.setBand(coin.id, { band: verdict, score: coin._score.total, symbol: coin.symbol.toUpperCase(), name: coin.name, updatedAt: cache.fetchedAt });
    }
    this.store.state.lastRefresh = cache.fetchedAt;
    this.store.save();

    if (!isBaseline) {
      for (const ev of events) {
        this.store.addAlert(ev);
        if (ev.direction === 'upgrade') {
          const text = `🚨 🎉 Band upgrade: ${bandEmoji(ev.to)} ${ev.name} (${ev.symbol}) moved ${ev.from} → ${ev.to} — Survival Score ${ev.prevScore} ⬆️ ${ev.score}/100.`;
          for (const chatId of this.store.state.subscribers) {
            try { await this.notify(chatId, text); } catch (e) { console.error('notify failed', chatId, e.message); }
          }
        }
      }
    }
    return { fetchedAt: cache.fetchedAt, baseline: isBaseline, events };
  }

  start(intervalMinutes) {
    const run = () => this.refreshOnce()
      .then(r => console.log(`[monitor] refresh ${r.fetchedAt} baseline=${r.baseline} band-changes=${r.events.length}`))
      .catch(e => console.error('[monitor] refresh failed:', e.message));
    run();
    this.timer = setInterval(run, intervalMinutes * 60 * 1000);
    return this.timer;
  }

  stop() { if (this.timer) clearInterval(this.timer); }
}
