/**
 * Local JSON store (data/ is gitignored):
 * - state.json:  subscribers, last known verdict band per coin, last refresh
 * - alerts.json: band-change event log (the agent's memory of upgrades)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    mkdirSync(dataDir, { recursive: true });
    this.statePath = join(dataDir, 'state.json');
    this.alertsPath = join(dataDir, 'alerts.json');
    this.state = existsSync(this.statePath)
      ? JSON.parse(readFileSync(this.statePath, 'utf8'))
      : { subscribers: [], bands: {}, lastRefresh: null, lastRecapSentDate: null };
    this.state.subscribers ||= [];
    this.state.bands ||= {};
    this.alerts = existsSync(this.alertsPath) ? JSON.parse(readFileSync(this.alertsPath, 'utf8')) : [];
  }

  save() { writeFileSync(this.statePath, JSON.stringify(this.state, null, 2)); }
  saveAlerts() { writeFileSync(this.alertsPath, JSON.stringify(this.alerts, null, 2)); }

  subscribe(chatId) {
    if (!this.state.subscribers.includes(chatId)) { this.state.subscribers.push(chatId); this.save(); return true; }
    return false;
  }
  unsubscribe(chatId) {
    const i = this.state.subscribers.indexOf(chatId);
    if (i >= 0) { this.state.subscribers.splice(i, 1); this.save(); return true; }
    return false;
  }
  isSubscribed(chatId) { return this.state.subscribers.includes(chatId); }

  getBand(coinId) { return this.state.bands[coinId] || null; }
  setBand(coinId, entry) { this.state.bands[coinId] = entry; }

  addAlert(event) {
    this.alerts.push(event);
    if (this.alerts.length > 500) this.alerts = this.alerts.slice(-500);
    this.saveAlerts();
  }
  recentAlerts(n = 10) { return this.alerts.slice(-n).reverse(); }
}
