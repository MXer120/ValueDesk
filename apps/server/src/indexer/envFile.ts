/**
 * The indexer's own settings file, read by every process at its start (main.ts imports this first).
 *
 * Why (2026-11-29): systemd reads the unit's EnvironmentFile once, when the supervisor starts (supervisor.ts), and every
 * indexer it spawns for a handover gets that environment as it was then. A changed setting (VALUESCAN_LIQ_CACHE_MB) reached
 * a process only through a full stop and start of the unit: a gap in every trade stream, where a handover has none. Read
 * here, a setting in the file takes effect at the next handover (release.sh, or `systemctl reload valuescan-indexer`).
 *
 * The file wins over the inherited value for every key it names; a key taken out of the file keeps what systemd gave.
 * Syntax as systemd's EnvironmentFile: KEY=VALUE per line, `#` / `;` comments, optional matching quotes. No file: nothing.
 * VALUESCAN_INDEXER_ENV_FILE names another file; empty turns it off.
 */
import { readFileSync } from 'node:fs';

export const INDEXER_ENV_FILE = '/etc/valuescan/indexer.local.env';

/** KEY=VALUE pairs of an EnvironmentFile's text. */
export function parseEnvFile(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2]!;
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) v = v.slice(1, -1);
    out.set(m[1]!, v);
  }
  return out;
}

/** Apply the file to `env`; returns the keys it set (logged), or null when there is no file. */
export function applyEnvFile(env: NodeJS.ProcessEnv = process.env, file = env.VALUESCAN_INDEXER_ENV_FILE ?? INDEXER_ENV_FILE): string[] | null {
  if (!file.trim()) return null;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const set: string[] = [];
  for (const [k, v] of parseEnvFile(text)) {
    if (env[k] !== v) set.push(k);
    env[k] = v;
  }
  return set;
}

if (process.env.NODE_TEST_CONTEXT === undefined) {
  const set = applyEnvFile();
  if (set?.length) console.log(`[indexer] settings from ${process.env.VALUESCAN_INDEXER_ENV_FILE || INDEXER_ENV_FILE}: ${set.join(', ')} (changed since the supervisor started)`);
}
