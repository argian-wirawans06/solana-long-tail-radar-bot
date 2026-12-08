/**
 * Runtime configuration. Secrets come from the environment or a local,
 * gitignored .env in the project root — never from committed files.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnv() {
  const envPath = join(ROOT, '.env');
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  }
}

loadEnv();

export const config = {
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
  coingeckoKey: process.env.COINGECKO_API_KEY || '',
  refreshMinutes: Math.max(1, Number(process.env.REFRESH_MINUTES || 30)),
  recapUtc: process.env.RECAP_UTC || '08:00', // HH:MM, UTC — daily recap push time
  dryRun: process.env.DRY_RUN === '1',
  dataDir: process.env.DATA_DIR || join(ROOT, 'data'),
};
