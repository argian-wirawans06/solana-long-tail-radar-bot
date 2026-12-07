/**
 * Pure message/callback handler: handleUpdate(update, ctx) -> Promise<actions[]>.
 * It never talks to Telegram directly — it returns actions for the
 * transport layer (src/telegram.js dispatch) to execute:
 *   { type: 'send',   chatId, text, markup? }            new message
 *   { type: 'edit',   chatId, messageId, text, markup? } edit in place (button nav)
 *   { type: 'answer', callbackQueryId, text? }           callback toast/ack
 * That is what makes the whole bot testable without a real bot token
 * (see scripts/simulate.mjs).
 *
 * ctx = { market: MarketData, store: Store }
 */
import { scoreCard, topList, rotationText, bandEmoji, fmt$ } from './format.js';

const HELP = [
  `🤖 Commands:`,
  `🔎 /score <symbol> — Survival Score breakdown (e.g. /score ZEREBRO)`,
  `🏆 /top — top 10 launchpad survivors right now`,
  `🔄 /rotation — narrative rotation (capital flowing in / out)`,
  `🌅 /recap — today's deterministic daily market recap`,
  `🔔 /alerts — verdict-band changes from the monitoring loop`,
  `✅ /subscribe — daily recap push + band-upgrade alerts`,
  `🔕 /unsubscribe — stop pushes`,
  ``,
  `Or just type naturally: "check ZEREBRO" works too.`,
].join('\n');

const START = [
  `👋 🛰️ I'm the Long-Tail Radar Agent.`,
  ``,
  `Most new Solana launchpad tokens die within weeks. I watch the Pump.fun ecosystem on CoinGecko data, score every token's survival fingerprints (0–100), track narrative rotation, and alert you when a token's verdict band upgrades.`,
  ``,
  HELP,
].join('\n');

/* ------------------------------------------------------------------ */
/* Inline keyboards (GMGN-style button grids)                          */
/* ------------------------------------------------------------------ */
const btn = (text, data) => ({ text, callback_data: data });
const kb = rows => ({ inline_keyboard: rows });

/** Main menu grid; the subscribe row flips with the chat's current state. */
function homeMarkup(subscribed) {
  return kb([
    [btn('🏆 Top 10', 'menu:top'), btn('🔄 Rotation', 'menu:rotation')],
    [btn('🌅 Daily Recap', 'menu:recap'), btn('🔔 Alerts', 'menu:alerts')],
    [subscribed ? btn('🔕 Unsubscribe', 'menu:unsubscribe') : btn('✅ Subscribe', 'menu:subscribe')],
  ]);
}

/** Single home row used under simple content views. */
const menuOnlyMarkup = () => kb([[btn('🏠 Main Menu', 'menu:home')]]);

/** Buttons under a score card. */
function scoreMarkup() {
  return kb([
    [btn('🏆 Top 10', 'menu:top'), btn('🔄 Rotation', 'menu:rotation')],
    [btn('🏠 Main Menu', 'menu:home')],
  ]);
}

/** Top-10 view: tap-to-score buttons for the top 5, then refresh / home. */
function topMarkup(coins) {
  const rows = [];
  const tokenBtns = coins.slice(0, 5).map(c =>
    btn(`${bandEmoji(c._score.verdict)} ${c.symbol.toUpperCase()} ${c._score.total}`, `score:${c.symbol.toUpperCase()}`));
  for (let i = 0; i < tokenBtns.length; i += 2) rows.push(tokenBtns.slice(i, i + 2));
  rows.push([btn('🔄 Refresh', 'menu:top'), btn('🏠 Main Menu', 'menu:home')]);
  return kb(rows);
}

/* ------------------------------------------------------------------ */
/* Views — one { text, markup } per screen, shared by typed commands   */
/* (send a new message) and button navigation (edit in place).         */
/* ------------------------------------------------------------------ */
async function homeView(ctx, chatId) {
  return { text: START, markup: homeMarkup(ctx.store.isSubscribed(chatId)) };
}

async function topView(ctx) {
  const top = await ctx.market.top(10);
  return { text: topList(top, ctx.market.cache.fetchedAt), markup: topMarkup(top) };
}

async function rotationView(ctx) {
  const rot = await ctx.market.rotation();
  return { text: rotationText(rot, ctx.market.cache.fetchedAt), markup: menuOnlyMarkup() };
}

async function recapView(ctx) {
  const lines = await ctx.market.recapLines();
  const date = new Date().toISOString().slice(0, 10);
  return { text: [`🌅 Daily recap — ${date} (deterministic, generated from CoinGecko data)`, ``, ...lines].join('\n'), markup: menuOnlyMarkup() };
}

function alertsView(ctx) {
  const st = ctx.store.state;
  const bands = Object.values(st.bands);
  const counts = {};
  for (const b of bands) counts[b.band] = (counts[b.band] || 0) + 1;
  const summary = ['Established survivor', 'Holding on', 'Fragile', 'Critical']
    .map(b => `${bandEmoji(b)} ${b}: ${counts[b] || 0}`).join(' · ');
  const recent = ctx.store.recentAlerts(10);
  const lines = [
    `📡 Watchlist state — ${bands.length} Pump.fun tokens tracked`,
    summary,
    `🕒 Last refresh: ${st.lastRefresh || 'never'}`,
    ``,
  ];
  if (!recent.length) lines.push(`No verdict-band changes recorded yet. The monitor diffs bands every refresh; upgrades get pushed to subscribers.`);
  else {
    lines.push(`🔔 Recent band changes:`);
    for (const ev of recent) lines.push(`${ev.direction === 'upgrade' ? '⬆️' : '⬇️'} ${ev.symbol} — ${ev.from} → ${ev.to} (score ${ev.prevScore} → ${ev.score}) · ${String(ev.ts).slice(0, 16).replace('T', ' ')}Z`);
  }
  return { text: lines.join('\n'), markup: menuOnlyMarkup() };
}

function scoreView(coin, inUniverse) {
  return { text: scoreCard(coin, inUniverse), markup: scoreMarkup() };
}

const subscribeText = added => added
  ? `✅ Subscribed. You'll get the daily recap push and 🚨 alerts when a tracked token's verdict band upgrades. /unsubscribe anytime.`
  : `ℹ️ You're already subscribed. /unsubscribe to stop pushes.`;
const unsubscribeText = removed => removed
  ? `🔕 Unsubscribed. No more pushes — commands still work anytime.`
  : `You weren't subscribed. /subscribe if you want the daily recap + upgrade alerts.`;

/* ------------------------------------------------------------------ */
/* Callback queries (button taps)                                      */
/* ------------------------------------------------------------------ */
const EXPIRED = `⚠️ That button expired — /start for the menu`;

async function handleCallback(q, ctx) {
  const chatId = q.message && q.message.chat && q.message.chat.id;
  const messageId = q.message && q.message.message_id;
  const data = typeof q.data === 'string' ? q.data : '';
  const answer = text => ({ type: 'answer', callbackQueryId: q.id, text });
  if (chatId == null || messageId == null) return [answer(EXPIRED)];
  const editTo = (view, ackText) => [answer(ackText), { type: 'edit', chatId, messageId, text: view.text, markup: view.markup }];

  try {
    if (data === 'menu:home') return editTo(await homeView(ctx, chatId), '🏠 Main Menu');
    if (data === 'menu:top') return editTo(await topView(ctx), '🏆 Top 10');
    if (data === 'menu:rotation') return editTo(await rotationView(ctx), '🔄 Rotation');
    if (data === 'menu:recap') return editTo(await recapView(ctx), '🌅 Daily Recap');
    if (data === 'menu:alerts') return editTo(alertsView(ctx), '🔔 Alerts');
    if (data === 'menu:subscribe') {
      const added = ctx.store.subscribe(chatId);
      return editTo({ text: subscribeText(added), markup: homeMarkup(true) }, added ? '✅ Subscribed' : 'ℹ️ Already subscribed');
    }
    if (data === 'menu:unsubscribe') {
      const removed = ctx.store.unsubscribe(chatId);
      return editTo({ text: unsubscribeText(removed), markup: homeMarkup(false) }, removed ? '🔕 Unsubscribed' : 'ℹ️ Not subscribed');
    }
    if (data.startsWith('score:')) {
      const symbol = data.slice('score:'.length);
      if (!/^[A-Za-z0-9][A-Za-z0-9\-]{0,31}$/.test(symbol)) return [answer(EXPIRED)];
      const found = await ctx.market.findToken(symbol);
      if (!found) return [answer(EXPIRED)];
      return editTo(scoreView(found.coin, found.inUniverse), `🔎 ${symbol.toUpperCase()}`);
    }
    return [answer(EXPIRED)];
  } catch (e) {
    return [answer(`⚠️ Something went wrong (${e.message})`)];
  }
}

/* ------------------------------------------------------------------ */
/* Messages (typed commands + natural language)                        */
/* ------------------------------------------------------------------ */
export async function handleUpdate(update, ctx) {
  if (update && update.callback_query) return handleCallback(update.callback_query, ctx);

  const msg = update && update.message;
  if (!msg || typeof msg.text !== 'string') return [];
  const chatId = msg.chat && msg.chat.id;
  if (chatId == null) return [];
  const reply = text => [{ type: 'send', chatId, text }];
  const replyView = view => [{ type: 'send', chatId, text: view.text, markup: view.markup }];
  const text = msg.text.trim();

  try {
    if (/^\/start(@\w+)?$/i.test(text)) return replyView(await homeView(ctx, chatId));
    if (/^\/help(@\w+)?$/i.test(text)) return reply(HELP);

    let m;
    if ((m = text.match(/^\/score(@\w+)?\s+(.+)$/i))) {
      const found = await ctx.market.findToken(m[2]);
      if (!found) return reply(`🔍 Couldn't find "${m[2]}" on CoinGecko. Try a symbol (ZEREBRO), a name, or a CoinGecko id.`);
      return replyView(scoreView(found.coin, found.inUniverse));
    }
    if (/^\/score(@\w+)?$/i.test(text)) {
      // Bare /score (e.g. tapped from the Telegram command menu): don't just
      // bounce the user off a usage line — show the current #1 survivor's
      // full card plus a hint. Falls back to usage only if there is no data.
      const top = await ctx.market.top(1);
      if (!top.length) return reply(`🔎 Usage: /score <symbol or CoinGecko id> — e.g. /score ZEREBRO`);
      return replyView({
        text: [
          `🔎 No token picked — here's today's top survivor:`,
          ``,
          scoreCard(top[0], true),
          ``,
          `Want another? Send /score <symbol> — e.g. /score MOODENG`,
        ].join('\n'),
        markup: scoreMarkup(),
      });
    }

    if (/^\/top(@\w+)?$/i.test(text)) return replyView(await topView(ctx));

    if (/^\/rotation(@\w+)?$/i.test(text)) return replyView(await rotationView(ctx));

    if (/^\/recap(@\w+)?$/i.test(text)) return replyView(await recapView(ctx));

    if (/^\/alerts(@\w+)?$/i.test(text)) return replyView(alertsView(ctx));

    if (/^\/subscribe(@\w+)?$/i.test(text)) {
      return reply(subscribeText(ctx.store.subscribe(chatId)));
    }
    if (/^\/unsubscribe(@\w+)?$/i.test(text)) {
      return reply(unsubscribeText(ctx.store.unsubscribe(chatId)));
    }

    if (text.startsWith('/')) return reply(`🤔 Unknown command. Here's what I do:\n\n${HELP}`);

    // Natural-language fallback: "check ZEREBRO", "score for NEET?",
    // "how is comedian doing", or a bare symbol/name.
    const nl = text.match(/(?:check|score|look\s*up|how\s+is|what\s+about|price\s+of)\s+([a-z0-9][a-z0-9\- ]{0,40})/i);
    const bare = !nl && /^[a-z0-9][a-z0-9\- ]{0,40}$/i.test(text) ? text : null;
    const query = (nl ? nl[1] : bare || '').replace(/[?.!]+$/, '').trim();
    if (query) {
      const found = await ctx.market.findToken(query);
      if (found) return replyView(scoreView(found.coin, found.inUniverse));
      return reply(`🔍 I couldn't match "${query}" to a token on CoinGecko. Try /score with a symbol, or /top to see who's surviving.`);
    }
    return reply(`👋 I track Solana launchpad survival on CoinGecko data. Try "check ZEREBRO" — or:\n\n${HELP}`);
  } catch (e) {
    return reply(`⚠️ Something went wrong fetching live data (${e.message}). Try again in a moment — /top usually works.`);
  }
}
