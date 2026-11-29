/**
 * Side watcher for builder-fee-run.ts (2026-11-29): the bot's own builderFees counter reads far below what SoDEX
 * charged, so this sums SoDEX's fills (builderFee, exact) per leg and cancels the leg's bot through its running
 * executor once the target is paid. builder-fee-run.ts then sees the bot ended and does its wrap-up.
 *
 *   node --import tsx builder-fee-watch.ts --env <.env.live> --since <ISO> --leg spot:<port>:<algoId>:<usd> --leg perps:<port>:<algoId>:<usd>
 */
import { readFileSync } from 'node:fs';
import { hexToBytes, unwrapList } from '../../../../packages/sodex-core/src/index.ts';
import { readEnvText } from './allParts.ts';
import { SodexReads, SodexWallet } from './exchange.ts';
import { CopyWallet, ExecutorClient } from './executor.ts';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const args = process.argv;
const val = (n: string) => args[args.indexOf(n) + 1]!;
const env = readEnvText(readFileSync(val('--env'), 'utf8'));
const since = Date.parse(val('--since'));
const reads = new SodexReads(fetch as never);
const stamp = () => new Date().toISOString().slice(11, 19);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const legs = args.flatMap((a, i) => (a === '--leg' ? [args[i + 1]!] : [])).map((s) => {
  const [name, port, id, usd] = s.split(':');
  const envKey = name === 'spot' ? 'LIVE_FOLLOWER_KEY' : 'LIVE_LEADER_KEY';
  const key = hexToBytes(`0x${env[envKey]!.trim().replace(/^0x/i, '')}`);
  const client = new ExecutorClient({ base: `http://127.0.0.1:${port}/api/copy/v1` }, new CopyWallet(key), `vd-livetest-bf-${name}`, 'live');
  return { name: name as 'spot' | 'perps', id: id!, target: Number(usd), address: new SodexWallet(name!, key, reads).address, client, done: false };
});

async function paid(engine: 'spot' | 'perps', address: string): Promise<{ builder: number; sodex: number; notional: number; n: number }> {
  const seen = new Map<string, Any>();
  let until: number | null = null;
  const sym = engine === 'spot' ? 'vBTC_vUSDC' : 'BTC-USD';
  for (let i = 0; i < 80; i++) {
    const q = `/api/v1/${engine}/accounts/${address}/trades?symbol=${sym}&startTime=${since}${until !== null ? `&endTime=${until}` : ''}&limit=100`;
    let rows: Any[] = [];
    for (let k = 0; k < 5; k++) { try { rows = unwrapList<Any>(await reads.client.get<unknown>(q), 'trades'); break; } catch { await sleep(2_000 * 2 ** k); } }
    for (const r of rows) seen.set(`${r.tradeID}|${r.orderID}`, r);
    if (rows.length < 100) break;
    until = Math.min(...rows.map((r) => Number(r.time))) - 1;
  }
  let builder = 0, sodex = 0, notional = 0;
  for (const r of seen.values()) {
    const px = Number(r.price), n = px * Number(r.quantity);
    const inCoin = !/USDC/i.test(String(r.feeCoin ?? 'vUSDC'));
    const fee = Number(r.fee ?? 0) * (inCoin ? px : 1), bf = Number(r.builderFee ?? 0) * (inCoin ? px : 1);
    builder += bf; sodex += fee - bf; notional += n;
  }
  return { builder, sodex, notional, n: seen.size };
}

while (legs.some((l) => !l.done)) {
  for (const l of legs.filter((x) => !x.done)) {
    const p = await paid(l.name, l.address).catch((e) => { console.log(`${stamp()} [${l.name}] read failed: ${e}`); return null; });
    if (!p) continue;
    console.log(`${stamp()} [${l.name}] SoDEX fills ${p.n}, notional $${p.notional.toFixed(0)}, builder $${p.builder.toFixed(3)}/${l.target}, SoDEX's own $${p.sodex.toFixed(3)}`);
    if (p.builder >= l.target) {
      await l.client.algoAct('cancel', l.id).then(() => console.log(`${stamp()} [${l.name}] target paid: bot ${l.id} cancelled`)).catch((e) => console.log(`${stamp()} [${l.name}] cancel FAILED: ${e}`));
      l.done = true;
    }
  }
  await sleep(20_000);
}
process.exit(0);
