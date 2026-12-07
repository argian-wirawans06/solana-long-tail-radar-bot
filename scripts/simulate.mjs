#!/usr/bin/env node
/**
 * Local test harness — no Telegram token needed.
 * Feeds fake Telegram updates through the REAL handler against LIVE
 * CoinGecko data, then exercises the monitor's band-diff + alert dispatch
 * with a simulated band upgrade. Writes the transcript to TEST_RESULTS.md.
 *
 * The CoinGecko key is read at runtime from the Track A project's .env
 * (~/workspace/long-tail-analytics/.env) into this process's environment
 * only — it is never copied into this workspace or the transcript.
 */
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// --- runtime-only key loading (Track A .env, process env only) ---
if (!process.env.COINGECKO_API_KEY) {
  const trackAEnv = join(homedir(), 'workspace/long-tail-analytics/.env');
  if (existsSync(trackAEnv)) {
    for (const line of readFileSync(trackAEnv, 'utf8').split('\n')) {
      const m = line.match(/^COINGECKO_API_KEY=(.*)$/);
      if (m) process.env.COINGECKO_API_KEY = m[1].trim();
    }
  }
}
process.env.DATA_DIR = join(root, 'data', 'sim');
rmSync(process.env.DATA_DIR, { recursive: true, force: true });

const { CoinGecko } = await import('../src/coingecko.js');
const { MarketData } = await import('../src/market.js');
const { Store } = await import('../src/store.js');
const { Monitor } = await import('../src/monitor.js');
const { handleUpdate } = await import('../src/handler.js');
const { bandIndex, BANDS } = await import('../src/scoring.js');

const out = [];
const log = s => { out.push(s); console.log(s); };
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); log(`  -> ${ok ? 'PASS' : 'FAIL'} ${detail}`); };

const sentPushes = []; // captured subscriber pushes from the monitor
const notify = async (chatId, text) => { sentPushes.push({ chatId, text }); };

const cg = new CoinGecko(process.env.COINGECKO_API_KEY || '');
const market = new MarketData(cg);
const store = new Store(process.env.DATA_DIR);
const monitor = new Monitor(market, store, notify);
const ctx = { market, store };

log(`# Radar Agent — simulation transcript`);
log(`Run at: ${new Date().toISOString()} · CoinGecko plan: ${cg.pro ? 'Pro (Analyst key, runtime env only)' : 'public keyless'} · Data: LIVE`);
log(``);

log(`## Step 0 — monitor baseline refresh (live CoinGecko data)`);
const base = await monitor.refreshOnce();
log(`Baseline refresh at ${base.fetchedAt}: ${Object.keys(store.state.bands).length} tokens tracked, baseline=${base.baseline}`);
check('baseline refresh populates the watchlist', Object.keys(store.state.bands).length >= 50, `${Object.keys(store.state.bands).length} tokens`);
const topCoin = market.cache.pump[0];
const secondCoin = market.cache.pump[1];
log(`Top token right now: ${topCoin.name} (${topCoin.symbol.toUpperCase()}) score ${topCoin._score.total}`);
log(``);

let updateId = 1;
const markupData = a => (a.markup ? a.markup.inline_keyboard.flat().map(b => b.callback_data).join(' ') : '');
function logAction(a) {
  if (a.type === 'answer') log(`Bot: (toast) ${a.text}`);
  else if (a.type === 'edit') log(`Bot: [edit msg ${a.messageId}] ${a.text}`);
  else log(`Bot: ${a.text}`);
  if (a.markup) log(`Bot: [buttons] ${a.markup.inline_keyboard.map(r => r.map(b => `${b.text} -> ${b.callback_data}`).join(' | ')).join('  //  ')}`);
}
async function say(chatId, text) {
  log(`## User (chat ${chatId}): ${text}`);
  const actions = await handleUpdate({ update_id: updateId++, message: { chat: { id: chatId }, text } }, ctx);
  for (const a of actions) logAction(a);
  log(``);
  return actions;
}
async function press(chatId, messageId, data) {
  log(`## User (chat ${chatId}) taps button: ${data}`);
  const actions = await handleUpdate({ update_id: updateId++, callback_query: { id: `cbq-${updateId}`, data, message: { message_id: messageId, chat: { id: chatId } } } }, ctx);
  for (const a of actions) logAction(a);
  log(``);
  return actions;
}
const isEdit = (a, needle) => a.some(x => x.type === 'edit' && x.text && x.text.includes(needle));
const nonEmpty = a => a.length > 0 && a.every(x => x.text && x.text.length > 10);

let a;
a = await say(111, '/start');
check('/start greeting + command list', nonEmpty(a) && a[0].text.includes('/score'), '');

a = await say(111, `/score ${topCoin.symbol.toUpperCase()}`);
check(`/score for real top token (${topCoin.symbol.toUpperCase()})`, nonEmpty(a) && a[0].text.includes('Survival Score') && a[0].text.includes('Liquidity activity'), '');

a = await say(111, '/score');
check('bare /score shows top survivor card + hint', nonEmpty(a) && a[0].text.includes('Survival Score') && a[0].text.includes('/100') && a[0].text.includes('Want another?'), '');

a = await say(111, '/top');
check('/top 10 survivors', nonEmpty(a) && a[0].text.includes('Top 10'), '');

a = await say(111, '/rotation');
check('/rotation snapshot', nonEmpty(a) && a[0].text.includes('Flowing IN'), '');

a = await say(111, '/recap');
check('/recap deterministic daily recap', nonEmpty(a) && a[0].text.includes('Daily recap'), '');

a = await say(111, `check ${secondCoin.name}`);
check(`natural language "check ${secondCoin.name}"`, nonEmpty(a) && a[0].text.includes('Survival Score'), '');

a = await say(111, 'asdkfj qwerty zzz');
check('unknown gibberish gets a helpful reply, no crash', nonEmpty(a), '');

a = await say(999, '/subscribe');
check('/subscribe registers the chat', nonEmpty(a) && store.isSubscribed(999), '');

log(`## Step — simulated band upgrade`);
const victim = market.cache.pump.find(c => bandIndex(c._score.verdict) >= 1);
if (!victim) { check('simulated band upgrade', false, 'no token above Critical band to simulate with'); }
else {
  const realBand = victim._score.verdict;
  const fakeBand = BANDS[bandIndex(realBand) - 1];
  store.state.bands[victim.id] = { ...store.state.bands[victim.id], band: fakeBand, score: Math.max(0, victim._score.total - 12) };
  store.save();
  log(`Seeded ${victim.symbol.toUpperCase()} stored band as "${fakeBand}" (real: "${realBand}"); running monitor refresh…`);
  sentPushes.length = 0;
  const r2 = await monitor.refreshOnce();
  const ev = r2.events.find(e => e.coinId === victim.id);
  log(`Refresh at ${r2.fetchedAt}: ${r2.events.length} band change(s) detected`);
  check('monitor detects the band upgrade', Boolean(ev && ev.direction === 'upgrade'), ev ? `${ev.symbol} ${ev.from} -> ${ev.to}` : 'no event');
  const push = sentPushes.find(p => p.chatId === 999);
  if (push) log(`Push to subscriber 999: ${push.text}`);
  check('upgrade alert dispatched to subscriber', Boolean(push), `${sentPushes.length} push(es) captured`);
}

a = await say(999, '/alerts');
check('/alerts shows watchlist state + recorded change', nonEmpty(a) && a[0].text.includes('Watchlist state'), '');

a = await say(999, '/unsubscribe');
check('/unsubscribe removes the chat', nonEmpty(a) && !store.isSubscribed(999), '');

log(`## Step — inline keyboard navigation (callback queries)`);
const topSym = topCoin.symbol.toUpperCase();
a = await say(555, '/start');
check('/start carries the main-menu button grid', nonEmpty(a) && Boolean(a[0].markup) && markupData(a[0]).includes('menu:top') && markupData(a[0]).includes('menu:subscribe'), '');

a = await press(555, 42, 'menu:top');
check('button menu:top edits into the Top 10 view', isEdit(a, 'Top 10') && a.some(x => x.type === 'answer'), '');
check('top view carries tap-to-score token buttons', a.some(x => markupData(x).includes(`score:${topSym}`)) && a.some(x => markupData(x).includes('menu:home')), `score:${topSym}`);

a = await press(555, 42, `score:${topSym}`);
check(`button score:${topSym} edits into the score card`, isEdit(a, 'Survival Score') && isEdit(a, '/100') && a.some(x => markupData(x).includes('menu:top')), '');

a = await press(555, 42, 'menu:home');
check('button menu:home edits back to the main menu', isEdit(a, "I'm the Long-Tail Radar Agent") && a.some(x => markupData(x).includes('menu:top')), '');

a = await press(555, 42, 'menu:rotation');
check('button menu:rotation edits into the rotation view', isEdit(a, 'Flowing IN'), '');

a = await press(555, 42, 'menu:subscribe');
check('button menu:subscribe subscribes + flips the menu button', store.isSubscribed(555) && isEdit(a, 'Subscribed') && a.some(x => markupData(x).includes('menu:unsubscribe')), '');

a = await press(555, 42, 'menu:unsubscribe');
check('button menu:unsubscribe unsubscribes + flips back', !store.isSubscribed(555) && isEdit(a, 'Unsubscribed'), '');

a = await press(555, 42, 'menu:bogus');
check('stale/unknown button gets the expired toast, no crash', a.length === 1 && a[0].type === 'answer' && a[0].text.includes('expired'), '');

log(`## Summary`);
for (const r of results) log(`- ${r.ok ? '✅ PASS' : '❌ FAIL'} — ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
const passed = results.filter(r => r.ok).length;
log(``);
log(`**${passed}/${results.length} scenarios passed** against live CoinGecko data.`);

const md = [
  `# TEST RESULTS — Radar Agent simulation harness`,
  ``,
  `Generated by \`node scripts/simulate.mjs\` — fake Telegram updates through the real handler, LIVE CoinGecko data, no Telegram token involved. Outbound subscriber pushes were captured by a stub sender.`,
  ``,
  '```text',
  ...out,
  '```',
  ``,
].join('\n');
writeFileSync(join(root, 'TEST_RESULTS.md'), md);
console.log(`\nWrote TEST_RESULTS.md (${passed}/${results.length} passed)`);
process.exit(passed === results.length ? 0 : 1);
