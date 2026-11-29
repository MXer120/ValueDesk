/**
 * Builder-fee run (owner 2026-11-29): real maker bots on the two test wallets, at SoDEX's MAXIMUM builder fee, until a
 * set amount of builder fee has been paid to ValueDesk's builder (234812, the owner's own wallet: the fee moves between
 * his wallets; what is lost is SoDEX's fee and the spread).
 *
 *   - spot leg, wallet A (LIVE_FOLLOWER_KEY): spot maker on vBTC_vUSDC at 200 bp (spot cap; SoDEX charges sells only)
 *   - perps leg, wallet B (LIVE_LEADER_KEY): perps maker on BTC-USD at 20 bp (perps cap)
 *
 * Each leg runs its own local executor in live mode with EXECUTOR_TEST_ALGO_FEE (raise-only, self-hosted only), the
 * web's own bot specs (bots/presets.ts), and stops its bot (onStop close) once the bot has paid its target, then reads
 * SoDEX back. Checked on the way (the "tests"):
 *   T1 one approval of 2000 tenths: what SoDEX lists per engine (docs: spot 2000, perps 200)
 *   T2 the builder fee SoDEX charged per fill (rate on notional; sells only on spot), first perps builderFee on fills
 *   T3 the bot's own builderFees / tradeFees / volume against the sum of SoDEX's fills
 *   T4 the builder account's balances move by what the fills say (real-time credit, no claim)
 *   T5 lowering the approval back to what it was (25) is accepted, per engine
 *   T6 the spot bot's net PnL counts its fees (spot-bots memory: it showed $0.0000 with fees paid)
 *
 *   node --import tsx apps/executor/tools/live-test/builder-fee-run.ts --env <.env.live>            plan only
 *   node --import tsx apps/executor/tools/live-test/builder-fee-run.ts --env <.env.live> --go [--only spot|perps]
 *        [--spot-usd 15] [--perps-usd 20] [--max-hours 6]
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesToHex, hexToBytes, keccak256, unwrapList, utf8 } from '../../../../packages/sodex-core/src/index.ts';
import { canonicalJSON } from '../../../../packages/copy-engine/src/index.ts';
import { draftFor, specOf } from '../../../web/src/bots/presets.ts';
import { readEnvText } from './allParts.ts';
import { SodexReads, SodexWallet } from './exchange.ts';
import { CopyWallet, ExecutorProcess } from './executor.ts';
import { SelfTarget } from './target.ts';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (n: string) => process.argv.includes(n);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const stamp = () => new Date().toISOString().slice(11, 19);

const BUILDER_ID = 234812;
const BUILDER_WALLET = '0x1e4373480d82e1176342fa4a1a23a96211cf1dde';
const APPROVE = 2000;
const envFile = arg('--env') ?? '';
if (!existsSync(envFile)) throw new Error('--env <path to .env.live> is needed');
const env = readEnvText(readFileSync(envFile, 'utf8'));
const ONLY = arg('--only');
const MAX_MS = Number(arg('--max-hours') ?? 6) * 3_600_000;
const outDir = join(import.meta.dirname, '.state');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `builder-fee-run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
const result: Any = { startedAt: new Date().toISOString(), legs: {} };
const save = () => writeFileSync(outFile, JSON.stringify(result, null, 2));

const reads = new SodexReads(fetch as never);
const keyOf = (name: string): Uint8Array => {
  const hex = (env[name] ?? '').trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`${name} must be a private key`);
  return hexToBytes(`0x${hex}`);
};

interface Leg {
  name: 'spot' | 'perps';
  envKey: string;
  symbol: string;
  feeTenths: number;
  targetUsd: number;
  spec: (mid: number) => Record<string, unknown>;
}
const ALL_LEGS: Leg[] = [
  {
    name: 'spot', envKey: 'LIVE_FOLLOWER_KEY', symbol: 'vBTC_vUSDC', feeTenths: 2000, targetUsd: Number(arg('--spot-usd') ?? 15),
    // $10 orders (the spot minimum), at most $20 held: the executor sets aside held + 2 quotes = $40 of the wallet's ~$44.8.
    spec: (mid) => specOf({ ...draftFor('maker', 'balanced', 'vBTC_vUSDC'), paper: false, orderUsd: 10, maxInventoryUsd: 20, maxLossUsd: 30, volumeTargetUsd: 4_000, label: 'builder-fee run spot 200bp' }, mid),
  },
  {
    name: 'perps', envKey: 'LIVE_LEADER_KEY', symbol: 'BTC-USD', feeTenths: 200, targetUsd: Number(arg('--perps-usd') ?? 20),
    // $25 orders, at most $50 held at 10x ($5 margin) on ~$30: the $20 of builder fee leaves margin to spare.
    spec: (mid) => specOf({ ...draftFor('maker', 'balanced', 'BTC-USD'), paper: false, leverage: 10, leverageAuto: false, orderUsd: 25, maxInventoryUsd: 50, maxLossUsd: 27, volumeTargetUsd: 12_000, label: 'builder-fee run perps 20bp' }, mid),
  },
];
const LEGS = ALL_LEGS.filter((l) => !ONLY || l.name === ONLY);

async function builderBalances(): Promise<{ spotUsdc: number; perps: number }> {
  const sp = await reads.client.spotBalances(BUILDER_WALLET).catch(() => ({} as Record<string, { total: number }>));
  const eq = await reads.equity(BUILDER_WALLET).catch(() => ({ equity: NaN }));
  return { spotUsdc: Number(sp.vUSDC?.total ?? 0), perps: eq.equity };
}

async function approvals(address: string): Promise<{ spot: number | null; perps: number | null }> {
  return { spot: await reads.client.builderApproval(address, BUILDER_ID, 'spot'), perps: await reads.client.builderApproval(address, BUILDER_ID, 'perps') };
}

/** SoDEX's fills of the market since `since`, spot or perps, paged (the spot trades route has the same shape). */
async function fillsOf(engine: 'spot' | 'perps', address: string, symbol: string, since: number): Promise<Any[]> {
  if (engine === 'perps') return reads.allFills(address, symbol, since, 60);
  const seen = new Map<string, Any>();
  let until: number | null = null;
  for (let i = 0; i < 60; i++) {
    const q = `/api/v1/spot/accounts/${address.toLowerCase()}/trades?symbol=${encodeURIComponent(symbol)}&startTime=${since}${until !== null ? `&endTime=${until}` : ''}&limit=100`;
    let data: unknown = null;
    for (let k = 0; k < 5; k++) {
      try { data = await reads.client.get<unknown>(q); break; } catch { await sleep(2_000 * 2 ** k); }
    }
    const rows = unwrapList<Any>(data, 'trades');
    for (const r of rows) seen.set(`${r.tradeID ?? ''}|${r.orderID ?? ''}|${r.time}|${r.quantity}`, {
      side: String(r.side).toUpperCase() === 'SELL' ? 'sell' : 'buy', price: Number(r.price), qty: Number(r.quantity), fee: Number(r.fee ?? 0),
      builderFee: Number(r.builderFee ?? 0), feeCoin: String(r.feeCoin ?? ''), maker: r.isMaker === true, time: Number(r.time),
    });
    if (rows.length < 100) break;
    until = Math.min(...rows.map((r) => Number(r.time))) - 1;
  }
  return [...seen.values()].filter((f) => f.time >= since - 1_000).sort((a, b) => a.time - b.time);
}

/** Per-fill rates and totals in USD (a buy's spot fee is in the coin: valued at the fill price). */
function summarize(engine: 'spot' | 'perps', fills: Any[]) {
  let notional = 0, fee = 0, builder = 0, sells = 0, buys = 0;
  const rates = new Map<string, number>();
  for (const f of fills) {
    const n = f.price * f.qty;
    notional += n;
    if (f.side === 'sell') sells += n; else buys += n;
    const inCoin = engine === 'spot' && f.side === 'buy' && f.feeCoin && !/USDC/i.test(f.feeCoin);
    const feeUsd = inCoin ? f.fee * f.price : f.fee;
    const bUsd = inCoin ? f.builderFee * f.price : f.builderFee;
    fee += feeUsd;
    builder += bUsd;
    const k = `${f.side}/${f.maker ? 'maker' : 'taker'}: fee ${(feeUsd / n * 1e4).toFixed(1)} bp, builder ${(bUsd / n * 1e4).toFixed(1)} bp`;
    rates.set(k, (rates.get(k) ?? 0) + 1);
  }
  return { fills: fills.length, notionalUsd: notional, buysUsd: buys, sellsUsd: sells, feeUsdTotal: fee, builderUsd: builder, sodexUsd: fee - builder, rateKinds: Object.fromEntries(rates) };
}

/* ------------------------------------------------------------------ plan ----- */

const wallets = new Map<string, SodexWallet>();
for (const l of LEGS) {
  const w = new SodexWallet(l.name, keyOf(l.envKey), reads);
  await w.load();
  wallets.set(l.name, w);
  const appr = await approvals(w.address);
  const eq = await reads.equity(w.address);
  const sp = await reads.client.spotBalances(w.address);
  const rate = l.feeTenths / 1e5;
  const volume = l.name === 'spot' ? (l.targetUsd / rate) * 2 : l.targetUsd / rate;
  console.log(`${stamp()} ${l.name}: wallet ${w.address.slice(0, 6)}…${w.address.slice(-4)} (account ${w.accountId}) perps $${eq.equity.toFixed(2)}, spot USDC $${Number(sp.vUSDC?.total ?? 0).toFixed(2)}, approval now spot ${appr.spot} / perps ${appr.perps}`);
  console.log(`         bot ${l.symbol} maker at ${l.feeTenths / 10} bp builder fee until $${l.targetUsd} paid: about $${volume.toFixed(0)} of fills${l.name === 'spot' ? ' (half of it sells)' : ''}; SoDEX's own fee on that about $${(volume * (l.name === 'spot' ? 3.5 : 1.2) / 1e4).toFixed(2)} at maker rates`);
}
console.log(`${stamp()} builder ${BUILDER_ID} balances now: ${JSON.stringify(await builderBalances())}`);
if (!has('--go')) { console.log('plan only: nothing signed (add --go)'); process.exit(0); }

/* -------------------------------------------------------------------- go ----- */

const termsMod = (await import('../../../web/src/legal/copyTerms.ts')) as { COPY_TERMS: unknown };
const termsHash = bytesToHex(keccak256(utf8(canonicalJSON(termsMod.COPY_TERMS))));
const country = (env.LIVE_COUNTRY ?? '').trim().toUpperCase();
if (!country) throw new Error('LIVE_COUNTRY is needed in the env file');
result.builderBefore = await builderBalances();

let stopping = false;
process.on('SIGINT', () => { if (stopping) process.exit(130); stopping = true; console.log(`${stamp()} Ctrl+C: stopping the bots (close), wait…`); });

async function runLeg(l: Leg): Promise<Any> {
  const w = wallets.get(l.name)!;
  const out: Any = { wallet: w.address, symbol: l.symbol, feeTenths: l.feeTenths, targetUsd: l.targetUsd };
  result.legs[l.name] = out;
  const say = (s: string) => console.log(`${stamp()} [${l.name}] ${s}`);
  out.approvalBefore = await approvals(w.address);
  out.approvalAfterRaise = { listedAs: await w.approveBuilder(BUILDER_ID, APPROVE), ...(await approvals(w.address)) };
  say(`T1 approved ${APPROVE}: SoDEX lists spot ${out.approvalAfterRaise.spot} / perps ${out.approvalAfterRaise.perps}`);
  save();

  const dir = mkdtempSync(join(tmpdir(), `vd-bfrun-${l.name}-`));
  const proc = new ExecutorProcess({
    mode: 'live', owner: w.address, dataDir: dir, logFile: join(dir, 'executor.log'), executorId: `vd-livetest-bf-${l.name}`,
    extraEnv: { EXECUTOR_TEST_ALGO_FEE: String(l.feeTenths) },
  });
  const t = new SelfTarget(proc, new CopyWallet(keyOf(l.envKey)), 'live');
  await t.start();
  out.executorLog = join(dir, 'executor.log');
  say(`executor up (log ${out.executorLog})`);
  await t.acceptTerms(country, termsHash);
  const k = await t.createKey(1);
  await w.registerKey(k.name, k.address, 1, l.name === 'spot' ? ['spot', 'perps'] : ['perps']);
  for (let i = 0; i < 20; i++) {
    const x = await t.verifyKey().catch(() => null);
    if (x?.registered) break;
    await sleep(3_000);
  }
  say(`key ${k.name} registered${l.name === 'spot' ? ` (on spot: ${(await reads.client.apiKeys(w.address, 'spot')).some((r) => r.name === k.name)})` : ''}`);

  const mid = l.name === 'spot'
    ? ((await reads.client.spotMids()) as Array<{ symbol: string; price: number }>).find((m) => m.symbol === l.symbol)?.price ?? 0
    : (await reads.quote(l.symbol)).mid;
  const spec = l.spec(mid);
  out.spec = spec;
  const since = Date.now();
  out.startedAt = since;
  const v0 = (await t.algoStart(spec as Any)) as Any;
  const id = v0.algo.id as string;
  say(`bot ${id} ${v0.algo.status}`);
  save();

  let last: Any = {};
  while (!stopping && Date.now() - since < MAX_MS) {
    await sleep(30_000);
    const v = (await t.algo(id).catch(() => null)) as Any;
    if (!v) continue;
    const b = v.bot ?? {};
    last = { status: v.algo.status, fills: b.fills, volume: Number(b.volume ?? 0), builderFees: Number(b.builderFees ?? 0), tradeFees: Number(b.tradeFees ?? 0), net: Number(b.net ?? b.pnl ?? 0), inventory: b.inventory };
    out.progress = last;
    save();
    say(`${v.algo.status} fills ${last.fills ?? 0} vol $${last.volume.toFixed(0)} builder $${last.builderFees.toFixed(2)}/${l.targetUsd} trade fees $${last.tradeFees.toFixed(2)} net $${last.net.toFixed(2)} inv ${Number(last.inventory ?? 0).toPrecision(3)}`);
    if (['done', 'cancelled', 'expired', 'failed'].includes(String(v.algo.status))) { say(`bot ended by itself: ${v.algo.status} ${v.algo.reason ?? ''}`); break; }
    if (last.builderFees >= l.targetUsd) { say('target reached'); break; }
  }
  await t.algoAct('cancel', id).catch((e) => say(`cancel: ${(e as Error).message}`));
  await sleep(25_000);
  const vEnd = (await t.algo(id)) as Any;
  const b = vEnd.bot ?? {};
  out.botEnd = { status: vEnd.algo.status, reason: vEnd.algo.reason ?? null, fills: b.fills, volume: Number(b.volume ?? 0), builderFees: Number(b.builderFees ?? 0), tradeFees: Number(b.tradeFees ?? 0), net: Number(b.net ?? b.pnl ?? 0), inventory: b.inventory };
  out.events = ((await t.events(id, 30).catch(() => [])) as Any[]).slice(-30).map((e) => e.text ?? JSON.stringify(e).slice(0, 200));
  out.refusals = t.refusalAlertsSince(0);
  await t.stop();

  await sleep(5_000);
  const fills = await fillsOf(l.name, w.address, l.symbol, since);
  out.sodex = summarize(l.name, fills);
  out.reconcile = {
    builderBotVsSodex: [out.botEnd.builderFees, out.sodex.builderUsd],
    tradeFeesBotVsSodex: [out.botEnd.tradeFees, out.sodex.sodexUsd],
    volumeBotVsSodex: [out.botEnd.volume, out.sodex.notionalUsd],
  };
  if (l.name === 'spot') out.spotLeft = await reads.client.spotBalances(w.address);
  else out.perpsLeft = { ...(await reads.equity(w.address)), position: await reads.position(w.address, l.symbol) };
  say(`SoDEX fills ${out.sodex.fills}, notional $${out.sodex.notionalUsd.toFixed(0)}, builder $${out.sodex.builderUsd.toFixed(4)}, SoDEX's own $${out.sodex.sodexUsd.toFixed(4)}; kinds ${JSON.stringify(out.sodex.rateKinds)}`);

  // T5: back to the approval the wallet had (the app's copy approval).
  const back = Math.max(out.approvalBefore.perps ?? 25, out.approvalBefore.spot ?? 25);
  out.approvalRestore = { to: back, listedAs: await w.approveBuilder(BUILDER_ID, back).catch((e) => `refused: ${(e as Error).message}`), ...(await approvals(w.address)) };
  say(`T5 approval back to ${back}: spot ${out.approvalRestore.spot} / perps ${out.approvalRestore.perps}`);
  save();
  return out;
}

const settled = await Promise.allSettled(LEGS.map((l) => runLeg(l)));
settled.forEach((s, i) => { if (s.status === 'rejected') { result.legs[LEGS[i]!.name] = { ...(result.legs[LEGS[i]!.name] ?? {}), error: String(s.reason?.stack ?? s.reason) }; console.log(`[${LEGS[i]!.name}] FAILED: ${s.reason}`); } });
await sleep(10_000);
result.builderAfter = await builderBalances();
result.builderDelta = { spotUsdc: result.builderAfter.spotUsdc - result.builderBefore.spotUsdc, perps: result.builderAfter.perps - result.builderBefore.perps };
result.endedAt = new Date().toISOString();
result.minutes = (Date.now() - t0) / 60_000;
save();
console.log(`${stamp()} T4 builder balance change: ${JSON.stringify(result.builderDelta)} (fills say spot $${(result.legs.spot?.sodex?.builderUsd ?? 0).toFixed(4)}, perps $${(result.legs.perps?.sodex?.builderUsd ?? 0).toFixed(4)})`);
console.log(`${stamp()} results: ${outFile}`);
process.exit(0);
