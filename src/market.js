/**
 * Market data service: owns the in-memory cache of scored tokens and
 * answers every data question the handler asks. Cache is refreshed by the
 * monitor loop; reads lazily trigger a refresh if the cache is empty.
 */
import { survivalScore, narrativeRotation, dailyRecap } from './scoring.js';

export class MarketData {
  constructor(cg) {
    this.cg = cg;
    this.cache = null; // { fetchedAt, pump, solana, categories, global, trending }
  }

  /** One full refresh = 5 CoinGecko calls. Returns the raw cache. */
  async refresh() {
    const [global, trending, categories, pumpFun, solana] = [
      await this.cg.global(),
      await this.cg.trending(),
      await this.cg.categories(),
      await this.cg.pumpFun(100),
      await this.cg.solanaEcosystem(100),
    ];
    const scoreAll = list => list.map(c => ({ ...c, _score: survivalScore(c) }));
    this.cache = {
      fetchedAt: new Date().toISOString(),
      global, trending, categories,
      pump: scoreAll(pumpFun).sort((a, b) => b._score.total - a._score.total),
      solana: scoreAll(solana),
    };
    return this.cache;
  }

  async ensure() { if (!this.cache) await this.refresh(); return this.cache; }

  async top(n = 10) { const c = await this.ensure(); return c.pump.slice(0, n); }
  async rotation() { const c = await this.ensure(); return narrativeRotation(c.categories); }

  async recapLines() {
    const c = await this.ensure();
    return dailyRecap({
      global: c.global,
      narratives: narrativeRotation(c.categories),
      trending: c.trending,
      solana: c.pump,
    });
  }

  /**
   * Resolve a free-text query (symbol, name, or CoinGecko id) to a scored
   * token. Primary source: the Pump.fun category markets (the agent's
   * universe). Fallback: CoinGecko /search -> /coins/markets?ids= so a
   * token outside the current top-100 category page still gets a card,
   * clearly flagged as outside the tracked universe.
   */
  async findToken(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return null;
    const c = await this.ensure();
    const inUniverse =
      c.pump.find(t => t.id === q) ||
      c.pump.find(t => t.symbol.toLowerCase() === q) ||
      c.pump.find(t => t.name.toLowerCase() === q) ||
      c.pump.find(t => t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q));
    if (inUniverse) return { coin: inUniverse, inUniverse: true };

    const found = await this.cg.search(q);
    const coins = (found && found.coins) || [];
    const pick =
      coins.find(x => x.id === q) ||
      coins.find(x => (x.symbol || '').toLowerCase() === q) ||
      coins.find(x => (x.name || '').toLowerCase() === q) ||
      coins[0];
    if (!pick) return null;
    const rows = await this.cg.marketsByIds([pick.id]);
    if (!rows || !rows.length) return null;
    const coin = { ...rows[0], _score: survivalScore(rows[0]) };
    return { coin, inUniverse: false };
  }
}
