/** Telegram text formatting helpers (plain text + emoji, no parse_mode risk). */
export const fmt$ = n => n == null ? '—'
  : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B'
  : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M'
  : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K'
  : '$' + (+n).toFixed(6);
export const fmtPrice = n => n == null ? '—' : n >= 1 ? '$' + (+n).toFixed(2) : n >= 0.01 ? '$' + (+n).toFixed(4) : '$' + (+n).toFixed(8);
export const pct = n => n == null ? '—' : (n >= 0 ? '+' : '') + (+n).toFixed(1) + '%';

const BAND_EMOJI = { 'Established survivor': '🟢', 'Holding on': '🟡', 'Fragile': '🟠', 'Critical': '🔴' };
export const bandEmoji = v => BAND_EMOJI[v] || '⚪';

export function scoreCard(coin, inUniverse = true) {
  const s = coin._score;
  const p = s.parts;
  const lines = [
    `🛰️ ${bandEmoji(s.verdict)} ${coin.name} (${coin.symbol.toUpperCase()}) — Survival Score: ${s.total}/100`,
    `🎯 Verdict: ${s.verdict.toUpperCase()}`,
    ``,
    `💧 Liquidity activity: ${p.liquidity}/25 (turnover ${s.turnover}% of cap/day)`,
    `🏦 Market-cap maturity: ${p.maturity}/20`,
    `📅 Track record: ${p.age}/20 (${s.ageDays} days on market)`,
    `📈 Momentum stability: ${p.momentum}/20 (7d ${pct(coin.price_change_percentage_7d_in_currency ?? coin.price_change_percentage_7d)})`,
    `🛡️ Resilience: ${p.resilience}/15 (${pct(coin.ath_change_percentage)} from ATH)`,
    ``,
    `💵 Price: ${fmtPrice(coin.current_price)} (${pct(coin.price_change_percentage_24h)} / 24h)`,
    `💰 Market cap: ${fmt$(coin.market_cap)} · 🔊 24h volume: ${fmt$(coin.total_volume)}`,
  ];
  if (!inUniverse) lines.push(``, `Note: not in the current Pump.fun top-100 category page — scored live via CoinGecko search.`);
  return lines.join('\n');
}

const MEDALS = ['🥇', '🥈', '🥉'];
export function topList(coins, fetchedAt) {
  const rows = coins.map((c, i) => `${MEDALS[i] || `${i + 1}.`} ${bandEmoji(c._score.verdict)} ${c.symbol.toUpperCase()} — ${c._score.total}/100 (${c._score.verdict}) · ${fmt$(c.market_cap)}`);
  return [`🏆 Top ${coins.length} launchpad survivors right now`, ``, ...rows, ``, `📡 Data: CoinGecko · 🕒 refreshed ${fetchedAt}`].join('\n');
}

export function rotationText(rot, fetchedAt) {
  const line = r => `${r.change24h >= 0 ? '🟢' : '🔴'} ${r.name} — ${pct(r.change24h)} / 24h · ${fmt$(r.marketCap)}`;
  const inflow = rot.filter(r => r.flow === 'Inflow').slice(0, 5);
  const outflow = rot.filter(r => r.flow === 'Outflow').slice(-5).reverse();
  return [
    `🔄 Narrative rotation (categories ≥ $100M, size-weighted 24h momentum)`,
    ``,
    `📥 Flowing IN:`, ...(inflow.length ? inflow.map(line) : ['• (none above +1%)']),
    ``,
    `📤 Flowing OUT:`, ...(outflow.length ? outflow.map(line) : ['• (none below −1%)']),
    ``,
    `📡 Data: CoinGecko · 🕒 refreshed ${fetchedAt}`,
  ].join('\n');
}
