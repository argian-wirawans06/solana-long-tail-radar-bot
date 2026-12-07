/**
 * Minimal Telegram Bot API transport (fetch only, no framework).
 * DRY_RUN=1 logs outbound messages instead of sending them.
 */
export class Telegram {
  constructor(token, { dryRun = false } = {}) {
    this.token = token;
    this.dryRun = dryRun;
    this.base = `https://api.telegram.org/bot${token}`;
  }

  async api(method, params = {}) {
    if (this.dryRun && ['sendMessage', 'editMessageText', 'answerCallbackQuery'].includes(method)) {
      const preview = params.text ? `: ${String(params.text).slice(0, 120)}…` : '';
      console.log(`[DRY_RUN] ${method} -> ${params.chat_id ?? params.callback_query_id}${preview}`);
      return { ok: true, dryRun: true };
    }
    const res = await fetch(`${this.base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.ok) throw new Error(`Telegram ${method} failed: HTTP ${res.status} ${json ? JSON.stringify(json).slice(0, 160) : ''}`);
    return json.result;
  }

  sendMessage(chatId, text, replyMarkup) {
    // Telegram caps messages at 4096 chars; our replies are designed well under it.
    const params = { chat_id: chatId, text, disable_web_page_preview: true };
    if (replyMarkup) params.reply_markup = replyMarkup;
    return this.api('sendMessage', params);
  }

  editMessageText(chatId, messageId, text, replyMarkup) {
    const params = { chat_id: chatId, message_id: messageId, text, disable_web_page_preview: true };
    if (replyMarkup) params.reply_markup = replyMarkup;
    return this.api('editMessageText', params);
  }

  answerCallbackQuery(id, text) {
    const params = { callback_query_id: id };
    if (text) params.text = text;
    return this.api('answerCallbackQuery', params);
  }

  async getUpdates(offset, timeoutSec = 30) {
    if (this.dryRun) { await new Promise(r => setTimeout(r, 1000)); return []; }
    const res = await fetch(`${this.base}/getUpdates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ offset, timeout: timeoutSec, allowed_updates: ['message', 'callback_query'] }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.ok) throw new Error(`Telegram getUpdates failed: HTTP ${res.status}`);
    return json.result;
  }
}

/**
 * Execute handler actions through the transport.
 * Action model:
 *   { type: 'send',   chatId, text, markup? }                 -> sendMessage
 *   { type: 'edit',   chatId, messageId, text, markup? }      -> editMessageText
 *   { type: 'answer', callbackQueryId, text? }                -> answerCallbackQuery
 */
export async function dispatch(actions, telegram) {
  for (const a of actions || []) {
    if (a.type === 'send') await telegram.sendMessage(a.chatId, a.text, a.markup);
    else if (a.type === 'edit') await telegram.editMessageText(a.chatId, a.messageId, a.text, a.markup);
    else if (a.type === 'answer') await telegram.answerCallbackQuery(a.callbackQueryId, a.text);
  }
}
