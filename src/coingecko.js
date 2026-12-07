/**
 * CoinGecko API client — same Pro-key design as Track A:
 * - With COINGECKO_API_KEY: Pro base https://pro-api.coingecko.com/api/v3,
 *   header `x-cg-pro-api-key` (the hackathon Analyst key is a Pro key;
 *   sending it as a demo key to the public API returns HTTP 400).
 * - Without a key: public api.coingecko.com with slower spacing.
 * - Retries on 429. The key is used in the header only — never logged,
 *   never written to disk.
 * ALL market data in this project comes from the CoinGecko API.
 */
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class CoinGecko {
  constructor(key = '') {
    this.pro = Boolean(key);
    this.base = this.pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    this.headers = this.pro ? { 'x-cg-pro-api-key': key } : {};
    this.spacingMs = this.pro ? 1100 : 7000;
    this._lastCall = 0;
  }

  async get(path, tries = 3) {
    for (let i = 0; i < tries; i++) {
      const wait = this._lastCall + this.spacingMs - Date.now();
      if (wait > 0) await sleep(wait);
      this._lastCall = Date.now();
      const res = await fetch(this.base + path, { headers: this.headers });
      if (res.ok) return res.json();
      if (res.status === 429 && i + 1 < tries) { await sleep(this.pro ? 5000 : 20000); continue; }
      const body = await res.text().catch(() => '');
      throw new Error(`CoinGecko ${path.split('?')[0]} -> HTTP ${res.status} ${body.slice(0, 120)}`);
    }
    throw new Error(`CoinGecko ${path} failed after retries`);
  }

  markets(category, perPage = 100) {
    return this.get(`/coins/markets?vs_currency=usd&category=${category}&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=24h,7d`);
  }
  pumpFun(perPage = 100) { return this.markets('pump-fun', perPage); }
  solanaEcosystem(perPage = 100) { return this.markets('solana-ecosystem', perPage); }
  categories() { return this.get('/coins/categories'); }
  global() { return this.get('/global'); }
  trending() { return this.get('/search/trending'); }
  search(query) { return this.get(`/search?query=${encodeURIComponent(query)}`); }
  marketsByIds(ids) {
    return this.get(`/coins/markets?vs_currency=usd&ids=${ids.map(encodeURIComponent).join(',')}&price_change_percentage=24h,7d`);
  }
}
