# Volume maker: live runs of the front-of-queue configs (2026-11-04)

For the ValueDesk agents. Everything needed to run each maker config on SoDEX for real and judge it. Costs are in
bp of volume, tier 0, and include the 0.5 bp builder fee unless a line says otherwise.

**State.** Simulated over 8 hours. **No `ref: 'binance'` config has ever run live**: `bot-numbers.jsonl` has 0 lines
with it. The first job is to find out whether the simulated queue position is real.

**Fee change (2026-11-04).** `BOT_FEE` is now 0.1 bp (08a0640). Every cost, spend and threshold below was worked out
at 0.5 bp: for 0.1 bp, take 0.4 bp off each cost and threshold (the floor becomes 1.3 bp, E1 about 1.54 / 1.34 / 1.28).
Before a run, check that `bots.fee` is 1 in `https://www.valuedesk.so/api/copy/v1/info`. While it says 5 the release
isn't live, the run pays 0.5 bp and the harness's fee check fails.

## Rules

- Real money, on the owner's test wallet `0x04Fb…277d`, which is allowed in the live suite. The builder wallet
  `0x1e43…1dDe` stays out.
- The owner asked on 2026-11-04 that agents can run these. If your session wasn't told to run them, get the go first.
- Leave `EXECUTOR_LIVE_ALGOS_WALLETS` on server 2 as it is, until the owner says otherwise.
- The recorder on server 2 stops only when the owner says so (below).
- Run on `--target hosted`. A self-hosted executor has no Binance reference, so a `ref` bot just holds.

## The result

8 hours, 2026-11-03 23:40 to 2026-11-04 07:47 UTC, $12 quotes, fair price = Binance mid x EWMA basis (30 s half-life,
as the engine does).

| Config | Live today? | BTC cost | ETH cost | SOL cost | BTC / ETH / SOL volume, $/h | Front share |
|---|---|---|---|---|---|---|
| **E0** at the touch, no Binance | yes | 2.50 | 2.34 | 2.43 | 7,257 / 6,271 / 3,526 | 49-51% |
| **E1** Binance-led, pull at fair, step 500 ms | **yes, run this first** | 1.94 | 1.74 | 1.68 | 2,655 / 3,157 / 2,086 | 92-95% |
| **E2** E1 with pull 0.25 bp | yes, ETH and SOL only | 2.88 | 2.09 | 1.43 | 343 / 1,375 / 1,589 | 85-98% |
| E3 event-driven, pull at fair | needs code | 1.75 | 1.51 | 1.72 | 3,222 / 4,284 / 2,952 | 93-95% |
| E4 event-driven, pull 0.25 | needs code | 1.88 | 1.62 | 1.53 | 465 / 1,999 / 2,271 | 84-97% |
| E5 step 100 ms, pull at fair | needs code | 1.79 | 1.61 | 1.49 | 3,060 / 3,908 / 2,662 | 93-94% |
| E6 event-driven, pull 0.1 | needs code | 2.00 | 1.39 | 1.53 | 1,402 / 3,386 / 2,672 | 90-96% |

Cost here is `PNL-COST`: real PnL per volume, what live runs report as `costPerMillion` / 100. Front share is the
share of volume filled from the front of a queue, not by a print through the quote's price.

What this says:

- **E1 against E0:** 0.56-0.75 bp cheaper, 41-63% less volume. The saving is the through-price fills: their share of
  volume falls from about 50% to 5-8%, and the 30 s markout moves from -0.7 bp to about 0-0.3 bp.
- **The fee floor is 1.7 bp** (1.2 maker + 0.5 builder). With markouts near zero, 0.5 bp is out of reach on majors.
- **Against sodextra's reported 1.7 bp:** E1 at a 0.5 bp builder fee is 1.94 / 1.74 / 1.68, level at best. At 0.1 bp
  builder it would be 1.54 / 1.34 / 1.28.
- **Differences under about 0.2 bp are noise.** An inventory of up to $48 moving 1% is $0.48, on about $20k of volume
  per market. Markout (`ALL-IN` = fee + builder - markout at 30 s) is steadier: E1 1.71 / 1.51 / 1.43.
- **Hours differ a lot.** E1 per hour: BTC 1.15-3.21, ETH 0.96-2.56, SOL 0.73-4.10; volume BTC $2.1-5.2k/h, ETH
  $1.6-5.1k/h, SOL $1.5-3.3k/h. One hour proves nothing.
- **Feed delay matters little.** With the delay in `docs/BOTS.md` (p50 20-35 ms, p90 150-250 ms) instead of p50 9.5 ms:
  E1 `ALL-IN` 1.76 / 1.54 / 1.53, up by at most 0.10 bp. Front share 89-93%. Use this as the E1 expectation.
- **Sim against live, E0:** sim 2.34-2.50. Live 15-minute runs on 2026-11-02: BTC 2.1-2.3, ETH 1.95-2.9, SOL 2.0-4.8
  ($/1M ÷ 100). Those live runs had skew 3 and a 1 s pause, so this is a rough check, not a replay.

## Every config, and how to run it

Merged over `bot.makers`' own settings: `kind: mm`, `maxLossUsd: 2`, `volumeTargetUsd: 120000`, `onStop: close`.
All four JSON specs below were checked against `parseAlgoSpec` (2026-11-04).

| Config | `LIVE_BOT_MM` |
|---|---|
| E0 / V0 | `{"orderUsd":12,"maxInventoryUsd":24,"offsetTicks":0,"chaseTicks":1,"minRepriceMs":3000,"skewTicks":0}` |
| V1 (E0 with cap 4; sim costs no less, volume +16-21%; run only if asked) | `{"orderUsd":12,"maxInventoryUsd":48,"offsetTicks":0,"chaseTicks":1,"minRepriceMs":3000,"skewTicks":0}` |
| **E1** | `{"orderUsd":12,"maxInventoryUsd":48,"offsetTicks":0,"chaseTicks":1,"minRepriceMs":1000,"skewTicks":0,"ref":"binance"}` |
| E2 | `{"orderUsd":12,"maxInventoryUsd":48,"offsetTicks":0,"chaseTicks":1,"minRepriceMs":1000,"skewTicks":0,"ref":"binance","pullBps":0.25}` |

Not runnable or not comparable:

| Config | Why | Status |
|---|---|---|
| E3, E4, E6, V2, V3 | Needs event-driven steps and `minRepriceMs` under 1000. The parser refuses 0 | Code, below |
| E5 | Needs a 100 ms step for makers | Code, below |
| V4 (pull 0, .25, .5) | Same as E3 / E4, but its fair used a median basis over the whole 8 hours, which a live bot can't know | Use E3 / E4 |
| V5, V10 (lean) | Not in the engine; only simulated with that same median basis | Don't build yet |
| V6, V7, V11 (replace) | `stepMm` cancels, then sends; same median basis | Don't build yet |
| `pullBps` 0.1 at a 500 ms step | Parses, but never simulated at that step | Only as a new experiment |

### Other bots

- **Grid:** runs through `LIVE_BOT_GRID` and `--only bot.grid`, e.g. `{"rangePct":0.0016,"levels":9}`. Live 2026-11-02:
  0.5-6.8 bp at $35-89 per run, too little volume to say more.
- **sodex-mm v5:** not migrated. It doesn't quote majors; its case is wide books. Port still open.

## Preflight (read-only)

```bash
curl -s --limit-rate 1M "https://mainnet-gw.sodex.dev/api/v1/perps/accounts/0x04Fb8f9d0D8cd5495aa47e81Ca9804cdf32a277d/state" | cut -c1-200
```

On 2026-11-04 it showed equity $46.39, no position, no open order.

```bash
ssh almalinux@13.140.77.201 -i ~/.ssh/valuescan-contabo -o UserKnownHostsFile=~/.ssh/valuedesk-contabo2.known_hosts 'systemctl is-active valuescan-feed valuescan-executor; pgrep -c -f qrec.py; ls -t ~/qrec/q3-*.jsonl.gz | head -1'
```

Expect `active`, `active`, a non-zero count and a current file name. Without the recorder a run still gives costs, but
no queue evidence. If it is down and the owner hasn't stopped it, restart it with
`cd ~/qrec && nohup ./loop.sh >/dev/null 2>&1 &`.

**The budget gate.** The runner refuses when equity is under peak margin + spend (`run.ts:382`; print it with
`--budget`, nothing is signed):

| Run | Needs | At $46.39 |
|---|---|---|
| 1 market, cap $48 | $36.30 | fits |
| 2 markets, cap $24 | $36.56 | fits |
| 2 markets, cap $36 | $54.58 | refused |
| 2 markets, cap $48 | $72.60 | refused |
| 3 markets, cap $24 | $54.85 | refused |

So E1 and E2 run **one market at a time** unless the owner deposits more.

## The run

Node isn't on PATH on this laptop. Git Bash, repo root:

```bash
export PATH="/c/Users/lutzs/AppData/Local/ddx-tools/node-v24.22.1-win-x64:$PATH"
```

```bash
LIVE_ACCEPT_TERMS=2026-11-02 LIVE_BOT_MINUTES=60 LIVE_BOT_SYMBOLS=BTC-USD LIVE_BOT_MM='{"orderUsd":12,"maxInventoryUsd":48,"offsetTicks":0,"chaseTicks":1,"minRepriceMs":1000,"skewTicks":0,"ref":"binance"}' node node_modules/tsx/dist/cli.mjs apps/executor/tools/live-test/run.ts --slow --force --target hosted --only bot.makers
```

Check that `LIVE_ACCEPT_TERMS` still equals `termsVersion` in `https://www.valuedesk.so/api/copy/v1/info`.

Order, one at a time, spread over different hours. Spend is the sim's volume x cost:

| # | Config | Markets | Minutes | Expected spend |
|---|---|---|---|---|
| 1 | E0 | `BTC-USD,ETH-USD` | 30 | $1.64 |
| 2 | E0 | `SOL-USD` | 30 | $0.43 |
| 3-5 | E1 | `BTC-USD`, then `ETH-USD`, then `SOL-USD` | 60 each | $1.42 |
| 6-8, 9-11 | E1 again, two more rounds | same | 60 each | $2.84 |
| 12-13 | E2 | `ETH-USD`, then `SOL-USD` | 60 each | $0.52 |

About $6.85 and 12 hours of runs, plus each run's setup and close. E0 stays at 30 minutes because BTC at $1.81/h nears the bot's $2 loss limit.

**Stop and report** if equity gets too low for the next run, a bot ends `failed`, or the queue check below shows fewer
than 60% of fills ahead of 23342 in a round.

## After each run

1. **Cost:** the last lines of `apps/executor/tools/live-test/.state/bot-numbers.jsonl`: `costPerMillion` / 100,
   `volume`, `makerShare`, `rejects`, `minutes`, `at`.
2. **Queue position**, on server 2. Run it soon: it reads only the wallet's latest 1,000 fills. `TO` = `at` in epoch
   ms, `FROM` = `TO` - `minutes` x 60,000. Pass the `q3-*` files covering the window (named `q3-MMDDHHMM`, UTC):

   ```bash
   cd ~/qrec && python3 qjoin.py 0x04Fb8f9d0D8cd5495aa47e81Ca9804cdf32a277d FROM TO q3-FILE1.jsonl.gz q3-FILE2.jsonl.gz
   ```

   It sends no order and needs no key. It prints fills found in the recording, fills ahead of 23342, behind it, or with
   23342 not in the print (through-price fills fall here), a rough markout at 30 s, and the takers. The file being
   written buffers its last minutes, so if "found" is short, repeat after the hour's file closes. `qjoin.py` has only
   passed on synthetic data so far: check its first real output by hand.
3. **Who is trading:** `python3 qorder.py q3-FILE.jsonl.gz` shows 1002's and 23342's shares that hour.
4. **Write it down:** add the run to "Live numbers" in `docs/BOTS.md` with the config name and the `qjoin` line.

## Judging E1

Proposed thresholds, over the 3 rounds, volume-weighted per market. The owner may change them.

| Check | Works | Means |
|---|---|---|
| Fills ahead of 23342 + not in print | at least 85% | The queue model holds. Under 60%: it doesn't, and the sim's numbers don't apply |
| Cost | BTC at most 2.2, ETH and SOL at most 2.1 (E1 sim + about 0.3) | Beats E0 live |
| Volume | at least half the sim's | The cost isn't bought with no volume |
| Markout at 30 s | BTC at least -0.1, ETH and SOL at least 0 | Through-price fills really went |
| `rejects` | report the count | Refusals wait 0.5 s, doubling; the sim doesn't model this |

If E1 passes, make it the `lead` preset (`presets.ts`), then consider the code below. If it fails, report it with the
`qjoin` output; don't tune on a single hour.

## Code the blocked configs need

Build only after E1 passes live. Against E1 the sim shows mainly volume: E3 is +21 / +36 / +42%, cost -0.19 / -0.23 /
+0.04 bp.

| Change | Where | Gives |
|---|---|---|
| Place on Binance ticks and fills, not only cancel. Coalesce per algo, keep to one step at a time | `packages/copy-engine/src/algo/runtime.ts:469` `onReference`; tick at `:85`, `:399` | E3, E4, E6 |
| Allow `mm.minRepriceMs` under 1000 | `packages/copy-engine/src/algo/spec.ts:61`, then the post-only refusal backoff at `runtime.ts:262` | E3-E6 |
| A shorter step for `ref` makers | `runtime.ts:85`, `:399` | E5 |
| Per-market `pullBps` defaults (ETH 0.1, SOL 0.25, BTC 0) | `presets.ts` strategy `lead` | Per-market best: 1.75 / 1.39 / 1.53 |

Keep tests green and ship as usual. Don't lower limits for anyone but the `ref` maker without saying why.

## Where the engine differs from the sim

- **Unwinding side.** The sim doesn't quote it past the pull line. The engine (`bots.ts:174-176`) always quotes it,
  capped at fair, with no `pullBps`. At pull 0 this is only a deeper quote. At pull above 0 the engine's unwinding side
  stands closer to fair than the sim's, so E2 may take more bad fills than shown.
- **Refusals.** The sim has no post-only refusals; live ETH runs saw 39-59 per 15 minutes, SOL 11-59.
- **Queue rule.** The sim assumes every quote is behind other makers and ahead of 23342. That's the thing being tested.
- **Other users.** Only one simulated bot exists. Several users at the same price share the same front.
- **Size.** All numbers are at $12. Larger quotes are untested.

## Why it works, and what could break it

SoDEX's public trades carry maker and taker account ids. Within one taker order, prints in trade-id order are the
queue. Overnight:

- **Maker:** account 23342 fills about 98-99% of majors volume and re-posts behind everyone. Other makers filled ahead
  of it against behind it: BTC 1327 / 3, ETH 1357 / 1. **SOL 0 / 1: no real evidence for SOL.**
- **Taker:** account 1002 alternates sides, about 92% flips, net flat: BTC about $3.5k, ETH about $3.0k, SOL about $100
  an order. Its share varied: BTC 55-89%, ETH 62-84%, SOL 34-95%.

Risks:

- All of this rests on one maker and one taker that look like a venue-run loop. If either changes, the cost changes.
  Check `qorder.py` each round.
- The 40-minute sample that showed 84-89% front share for E0 was misleading: over 8 hours it is 49-51%.
- All costs are tier 0 (maker 1.2). Tier 1, above $5M of 14-day volume, is 1.0.

## Files

| What | Where |
|---|---|
| Recorder, sims, join, raw results | server 2 `~/qrec`: `loop.sh`, `qrec.py`, `fsim.py`, `fsweep.sh`, `fsweep2.sh`, `qorder.py`, `qjoin.py`; `sweep2-overnight.txt`, `hours-overnight.txt`, `sweep-overnight.txt`, `feedlat.txt`, `closed.txt`, `q3-*.jsonl.gz` |
| Their source | laptop `.work/spread/platforms/sodex/sodex-mm/ops/` |
| Rerun E-configs | `cd ~/qrec && bash fsweep2.sh $(cat closed.txt)`, heavy: run it niced with `ulimit -v 4500000`, as `chain.sh` does |
| Stop the recorder (owner only) | `touch ~/qrec/STOP` ends it at the hour; about 2 MB an hour, 90 GB free |
