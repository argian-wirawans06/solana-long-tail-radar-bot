/**
 * Launchpad Survival Score — copied/adapted from the Track A project
 * (Solana Long-Tail Radar, ~/workspace/long-tail-analytics/scoring.js).
 * Same methodology, same 5 components, same verdict bands. Do not diverge:
 * both hackathon entries must tell one consistent story.
 *
 *   1. Liquidity activity (0–25): 24h volume / market-cap ratio, log-scaled.
 *   2. Market-cap maturity (0–20): log10(market cap), $10k → 0, $100M → 20.
 *   3. Track record / age (0–20): days since ATL date, capped at 365 days.
 *   4. Momentum stability (0–20): rewards modest 7d momentum, penalises
 *      crashes (< -30%/7d) and parabolic blow-offs (> +150%/7d).
 *   5. Resilience (0–15): distance from ATH + intraday range.
 *
 * Verdict bands: 70+ "Established survivor", 50–69 "Holding on",
 * 30–49 "Fragile", <30 "Critical".
 */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const logScale = (v, lo, hi) => (hi === lo ? 0 : clamp((v - lo) / (hi - lo), 0, 1));

export const BANDS = ['Critical', 'Fragile', 'Holding on', 'Established survivor'];
export const bandIndex = verdict => BANDS.indexOf(verdict);

export function survivalScore(c) {
  const mcap = c.market_cap || 0;
  const vol = c.total_volume || 0;
  const ratio = mcap > 0 ? vol / mcap : 0;
  const liquidity = 25 * logScale(Math.log10(ratio + 0.001), Math.log10(0.005), Math.log10(2));
  const maturity = mcap > 0 ? 20 * logScale(Math.log10(mcap), 4, 8) : 0;
  let ageDays = 0;
  if (c.atl_date) ageDays = Math.max(0, (Date.now() - new Date(c.atl_date).getTime()) / 864e5);
  const age = 20 * clamp(ageDays / 365, 0, 1);
  const ch7 = c.price_change_percentage_7d_in_currency ?? c.price_change_percentage_7d ?? 0;
  let momentum;
  if (ch7 >= -10 && ch7 <= 60) momentum = 14 + 6 * (1 - Math.abs(ch7 - 10) / 70);
  else if (ch7 < -10) momentum = Math.max(0, 14 - (-10 - ch7) * 0.35);
  else momentum = Math.max(0, 20 - (ch7 - 60) * 0.15);
  const athDist = Math.abs(c.ath_change_percentage || 0);
  const rangePct = c.current_price > 0 ? ((c.high_24h || 0) - (c.low_24h || 0)) / c.current_price * 100 : 100;
  const resilience = 15 * (0.6 * clamp(1 - athDist / 99, 0, 1) + 0.4 * clamp(1 - rangePct / 80, 0, 1));
  const parts = {
    liquidity: +liquidity.toFixed(1),
    maturity: +maturity.toFixed(1),
    age: +age.toFixed(1),
    momentum: +clamp(momentum, 0, 20).toFixed(1),
    resilience: +resilience.toFixed(1),
  };
  const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  const verdict = total >= 70 ? 'Established survivor' : total >= 50 ? 'Holding on' : total >= 30 ? 'Fragile' : 'Critical';
  return { total, verdict, parts, ageDays: Math.round(ageDays), turnover: +(ratio * 100).toFixed(1) };
}

/** Narrative Rotation: categories ≥ $100M ranked by size-weighted 24h momentum. */
export function narrativeRotation(categories) {
  return categories
    .filter(c => c.market_cap >= 1e8)
    .map(c => {
      const ch = c.market_cap_change_24h || 0;
      const score = +(ch * (1 + Math.log10(Math.max(c.market_cap, 1)) / 20)).toFixed(2);
      return { id: c.id, name: c.name, marketCap: c.market_cap, change24h: +ch.toFixed(2), score, flow: ch > 1 ? 'Inflow' : ch < -1 ? 'Outflow' : 'Flat' };
    })
    .sort((a, b) => b.score - a.score);
}

/** Deterministic daily briefing generated purely from the data (no LLM). Same generator as Track A. */
export function dailyRecap({ global: g, narratives, trending, solana }) {
  const lines = [];
  const d = g && g.data ? g.data : {};
  if (d.total_market_cap && d.total_market_cap.usd) {
    lines.push(`🌍 Global crypto market cap is $${(d.total_market_cap.usd / 1e12).toFixed(2)}T across ${Number(d.active_cryptocurrencies || 0).toLocaleString('en-US')} tracked assets, with 24h market-cap change of ${(d.market_cap_change_percentage_24h_usd || 0).toFixed(2)}%. BTC dominance ${((d.market_cap_percentage && d.market_cap_percentage.btc) || 0).toFixed(1)}%, SOL ${((d.market_cap_percentage && d.market_cap_percentage.sol) || 0).toFixed(2)}%.`);
  }
  if (narratives && narratives.length) {
    const top = narratives[0], bottom = narratives[narratives.length - 1];
    lines.push(`🔥 Narrative rotation: capital is flowing into "${top.name}" (${top.change24h >= 0 ? '+' : ''}${top.change24h}% / 24h) and out of "${bottom.name}" (${bottom.change24h}% / 24h). Rotation, not a rising tide, is the story — long-tail Solana tokens live or die by which narrative bucket they sit in.`);
  }
  if (solana && solana.length) {
    const sorted = [...solana].filter(t => typeof t.price_change_percentage_24h === 'number').sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h);
    if (sorted.length > 2) {
      const gainer = sorted[0], loser = sorted[sorted.length - 1];
      lines.push(`In the Solana ecosystem, the strongest 24h move was ${gainer.name} (${gainer.symbol.toUpperCase()}) at ${gainer.price_change_percentage_24h.toFixed(1)}%, while ${loser.name} (${loser.symbol.toUpperCase()}) lagged at ${loser.price_change_percentage_24h.toFixed(1)}%.`);
    }
    const survivors = solana.filter(t => t._score && t._score.total >= 70).length;
    lines.push(`🌱 Launchpad survival check: ${survivors} of the ${solana.length} tracked long-tail Solana tokens currently score 70+ ("Established survivor"). The rest sit in the fragile/critical bands where most launchpad tokens historically go to zero — position sizing should assume mortality is the default.`);
  }
  if (trending && trending.coins && trending.coins.length) {
    const names = trending.coins.slice(0, 5).map(t => t.item.name).join(', ');
    lines.push(`🔍 Search attention (CoinGecko trending): ${names}. Attention leads liquidity by hours, not days — treat trending status as a starting signal, not a conclusion.`);
  }
  return lines;
}
