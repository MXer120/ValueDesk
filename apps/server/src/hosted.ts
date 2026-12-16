/**
 * HOSTED MODE - the public, read-only index API (VALUESCAN_HOSTED=1).
 *
 * Everything else in this server was built for one user on one machine: a
 * loopback bind, a token the Vite proxy injects, and routes that proxy that
 * user's own exchange traffic. None of that is safe on the internet. With the
 * web app talking to the exchanges directly (browser-direct - see
 * docs/ARCH-traffic.md), a public server only has to serve the index -
 * leaderboards, cohorts, screener, explore, the market map - and hosted mode
 * is exactly that and nothing more:
 *
 *   - ROUTE ALLOW-LIST. Only HOSTED_ROUTES answer; every other path is a 404,
 *     whatever plugin registered it. Matched on the route PATTERN the router
 *     chose (req.routeOptions.url), so percent-encoding cannot slip past it.
 *   - NO CUSTODY, WHATEVER THE ENV. Server signing and the .env key bootstrap
 *     are forced off (config.ts), the custodial route plugins are not even
 *     registered (index.ts), and their paths still answer 410.
 *   - NO LOCAL TOKEN. It keeps other processes on one machine out; a public
 *     read API has no such boundary. The index is GET only. The POSTs are what a
 *     visitor sends the owner - feedback and client error reports (routes/reports.ts):
 *     they need the site's own Origin, exactly, and have limits of their own.
 *   - PER-CLIENT RATE LIMITS keyed by the address Fastify derives through
 *     `trustProxy`, which believes X-Forwarded-For ONLY from the configured
 *     proxy hops (VALUESCAN_TRUST_PROXY). IPv6 clients are grouped by /64.
 *   - CORS locked to the site origin(s), no WebSocket hub, a minimal
 *     /api/health and API security headers (index.ts).
 *   - AN ORIGIN SECRET, when configured: every request but /api/health must
 *     carry it, so nobody reaches the server around the edge. Two values are
 *     accepted for the length of a rotation (parseOriginSecrets).
 *   - DIAGNOSTICS STAY ON THE INSTANCE. The indexer's status is never public;
 *     a minimal health view of it answers a caller on this instance only
 *     (ON_INSTANCE_ROUTES, isOnInstanceRequest, indexerHealth).
 *
 * Local dev is untouched while the switch is off: nothing here runs, and
 * hostedConfigFromEnv reads no other variable.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { KeyedLimiter, type Limit } from './rateLimit.js';
import { isSiteOrigin, normaliseOrigin } from './origin.js';
import type { FreshId } from './ops/statusModel.js';

// --- the allow-list ------------------------------------------------------------

/**
 * `read`     cheap: answered from the index file or a shared cache.
 * `upstream` each new input can cost fresh upstream requests (a wallet, a coin,
 *            an account id), so it is limited much tighter - it is how one
 *            client could otherwise spend this server's exchange budgets and get
 *            its egress address rate-limited for everyone, indexer included.
 * `auth`     a sign-in: rare for a human - the feedback chat's wallet
 *            sign-in (one signature per browser), and the SoPoints relay if it
 *            is ever listed again, whose every call is a request to a third
 *            party from this server's address - capped per client and overall.
 * `write`    a visitor's feedback and client error reports (routes/reports.ts):
 *            counted per client here, only ever with the site's Origin, and the
 *            route limits them far tighter still.
 * `admin`    the owner's admin suite (routes/admin.ts, dev.valuedesk.so): every route a
 *            POST that needs the SUITE's Origin exactly (GateOptions.admin), never the
 *            site's; counted as `read` here, and the route adds its own sign-in limits,
 *            a session on every route and a fresh signature on every write.
 */
export type RateClass = 'read' | 'upstream' | 'auth' | 'write' | 'admin';

export interface HostedRoute {
  method: 'GET' | 'POST';
  /** The route pattern exactly as registered - what req.routeOptions.url reports. */
  url: string;
  cls: RateClass;
  /** Non-empty values of these query parameters move a GET into `upstream` as well. */
  upstreamWhen?: readonly string[];
  /** Server-to-server internal POST authenticated by X-Internal-Token (no browser Origin header). */
  internal?: true;
}

/**
 * Everything a public server answers - final, per docs/ARCH-traffic.md §5.
 *
 * Every user's exchange traffic now leaves from that user's browser, so the
 * list is the index and a few answers that are about no user at all. Not
 * listed - so 404 in hosted mode - on purpose:
 *   - /ws, /api/md/*, /api/acct/*, /api/stats/*, /api/mirror/*, /api/onboarding,
 *     /api/wallet/*, /api/money/*, /api/deposit/*, /api/scan*: one user's
 *     exchange traffic, now browser-direct;
 *   - /api/vs/trader|fills|account|price, /api/external/leaderboard(/rank),
 *     /api/external/resolve-account: the web reads them itself (ARCH §1.2, §1.4);
 *   - /api/vs/index/status: the indexer's full diagnostics (wallet addresses,
 *     error text, a pid). A 404 for every caller, on the instance too - which is
 *     also how operations tell that hosted mode is in effect. Monitoring reads
 *     /api/vs/index/health instead: ON_INSTANCE_ROUTES below, not this list;
 *   - /api/points/* (the SoPoints relay, off: the page reads SoDEX's public data and a
 *     SoDEX sign-in, once confirmed, leaves the browser directly. The `auth` class stays
 *     for a state-changing route that may need it: exact site Origin, `auth` caps);
 *   - every custodial route, which answers 410 before this list is consulted.
 */
export const HOSTED_ROUTES: readonly HostedRoute[] = [
  { method: 'GET', url: '/api/health', cls: 'read' },
  // The index: leaderboards, cohorts, screener, explore, the market map.
  { method: 'GET', url: '/api/vs/leaderboard', cls: 'read', upstreamWhen: ['q'] },
  { method: 'GET', url: '/api/vs/explore', cls: 'read' },
  { method: 'GET', url: '/api/vs/cohorts', cls: 'read' },
  { method: 'GET', url: '/api/vs/cohorts/detail', cls: 'read' },
  { method: 'GET', url: '/api/vs/cohorts/map', cls: 'read' },
  { method: 'GET', url: '/api/vs/excluded', cls: 'read' },
  // SoDEX's Blind Box rules and opens feed: two public reads its host will not serve a browser (no CORS). Cached, so a
  // visitor costs no upstream call beyond the route's one a minute and one per 10 s (routes/sodexLottery.ts).
  { method: 'GET', url: '/api/vs/sodex/lottery/meta', cls: 'read' },
  { method: 'GET', url: '/api/vs/sodex/lottery/feed', cls: 'read' },
  // What boxes paid per tier, from the chain (routes/boxRewards.ts): one document, refreshed in the route.
  { method: 'GET', url: '/api/vs/sodex/lottery/rewards', cls: 'read' },
  // The signed-in Blind Box (routes/sodexLotteryUser.ts): the user's SoDEX token passed to SoDEX's box host, which sends
  // no CORS. Its reads by allow-list; an open or a merge only with the wallet's own EIP-712 signature; a claim of earned
  // boxes. Nothing kept. Its own limits in the route.
  { method: 'GET', url: '/api/vs/sodex/lottery/u/*', cls: 'upstream' },
  { method: 'POST', url: '/api/vs/sodex/lottery/u/box/open', cls: 'write' },
  { method: 'POST', url: '/api/vs/sodex/lottery/u/box/merge', cls: 'write' },
  { method: 'POST', url: '/api/vs/sodex/lottery/u/treasure/open', cls: 'write' },
  // Wealth's maintenance flag: same reason, same route file, read once every 30 s.
  { method: 'GET', url: '/api/vs/sodex/wealth/maintenance', cls: 'read' },
  { method: 'GET', url: '/api/vs/sodex/oi-excluded', cls: 'read' },
  // SoPoints difficulty: the big accounts' daily volume and OI (valuedesk/sodex/mmDaily.ts), cached an hour.
  { method: 'GET', url: '/api/vs/sodex/mm-daily', cls: 'upstream' },
  { method: 'GET', url: '/api/vs/cohorts/focus', cls: 'read' },
  { method: 'GET', url: '/api/vs/cohorts/wallets', cls: 'read' },
  // The liquidation heatmap (indexer/liqRead.ts): the cohort books, priced; the venues' market
  // lists (margin rules, open interest) are cached on the process, a minute to an hour.
  { method: 'GET', url: '/api/vs/liquidations', cls: 'read' },
  { method: 'GET', url: '/api/vs/liquidations/wallets', cls: 'read' },
  { method: 'GET', url: '/api/vs/liquidations/history', cls: 'read' },
  { method: 'GET', url: '/api/vs/liquidations/tiles', cls: 'read' },
  { method: 'GET', url: '/api/vs/liquidations/at', cls: 'read' },
  { method: 'GET', url: '/api/vs/liquidations/positions', cls: 'read' },
  // ...and live: one WebSocket per viewer, straight from the browser to the instance (routes/liqWs.ts).
  { method: 'GET', url: '/ws/liq', cls: 'read' },
  { method: 'GET', url: '/api/vs/screener', cls: 'read' },
  // Who traded a candle (flow/read.ts): the venues' public prints, both parties, kept by the indexer.
  { method: 'GET', url: '/api/vs/flow', cls: 'read' },
  { method: 'GET', url: '/api/vs/flow/wallet', cls: 'read' },
  { method: 'GET', url: '/api/vs/activity/coverage', cls: 'read' },
  // Aggregated server-side from the venues' trade streams - no one user's traffic.
  { method: 'GET', url: '/api/vs/whales', cls: 'read' },
  { method: 'GET', url: '/api/vs/positioning', cls: 'read' },
  // SoSoValue news. The process caches the page (valuedesk/sosovalue/news.ts);
  // without SOSOVALUE_API_KEY the route answers not_available.
  { method: 'GET', url: '/api/vs/news', cls: 'read' },
  // Other news sources' RSS feeds (valuedesk/feeds.ts), each read at most every 5 minutes: cached
  // reads, whoever asks.
  { method: 'GET', url: '/api/vs/news/sources', cls: 'read' },
  // A site's icon, kept a day per site - but the site is the caller's choice, and each new one is
  // two requests to the icon services from this server's address: upstream.
  { method: 'GET', url: '/api/vs/logo', cls: 'upstream' },
  // The economic calendar: the Fed's, BLS's and BEA's public calendars and
  // SoSoValue's, each read at most twice a day (valuedesk/calendar.ts).
  { method: 'GET', url: '/api/vs/calendar', cls: 'read' },
  // Official results of its releases, read by one watcher in this process at the release second,
  // and the Fed's current broadcast (both valuedesk/releases.ts): cached reads, whoever asks.
  { method: 'GET', url: '/api/vs/calendar/results', cls: 'read' },
  { method: 'GET', url: '/api/vs/fed/live', cls: 'read' },
  // What the markets expect of the FOMC (Kalshi, Polymarket), one meeting's history, and the
  // indicators' history from BLS, BEA, Census, DOL and the Fed (valuedesk/fedwatch.ts, indicators.ts): public data, cached on the
  // process; a meeting or an indicator not in their lists is answered without a fetch.
  { method: 'GET', url: '/api/vs/fedwatch', cls: 'read' },
  { method: 'GET', url: '/api/vs/fedwatch/history', cls: 'read' },
  { method: 'GET', url: '/api/vs/indicators', cls: 'read' },
  { method: 'GET', url: '/api/vs/indicator', cls: 'read' },
  // SoSoValue's US spot ETF flows (valuedesk/sosovalue/etf.ts), on the news key's budget, cached
  // 30 minutes per asset; not_available without SOSOVALUE_API_KEY.
  { method: 'GET', url: '/api/vs/etf/flows', cls: 'read' },
  // The shared price oracle (routes/oracle.ts): every caller shares one read per venue and coin a second -
  // but the coin is the caller's choice, and each coin not read this second is up to 19 venue requests
  // from this server's address: upstream (a ticket's poll, every 2 s, is 30 a minute).
  { method: 'GET', url: '/api/vs/wallet-history', cls: 'read' },
  { method: 'GET', url: '/api/vs/oracle', cls: 'upstream' },
  // The Live Feed's stream lookup: one cached read of a YouTube channel's /live
  // page per channel (valuedesk/youtube/live.ts); upstream, since a new channel is a fetch.
  { method: 'GET', url: '/api/vs/live', cls: 'upstream' },
  // One Hyperliquid leaderboard row from the index (the Scan profile's rank):
  // a lookup in the file already in memory, never a per-address upstream call.
  { method: 'GET', url: '/api/vs/lbrow', cls: 'read' },
  // A tracked wallet's fills as the index holds them (indexer/walletFills.ts): indexed reads, kept five minutes;
  // the Copy page's charts read the venue only for what the index does not hold.
  { method: 'GET', url: '/api/vs/wallet/fills', cls: 'read' },
  // The copy cards' hint: each Hyperliquid wallet's newest indexed fill time, one index step per wallet, kept a minute.
  { method: 'GET', url: '/api/vs/last-trades', cls: 'read' },
  // The Copy page's cards read ahead by the server (valuedesk/copyCards.ts): held answers only, no upstream read per request.
  { method: 'GET', url: '/api/vs/copy/cards', cls: 'read' },
  // The public status page (routes/status.ts, ops/status.ts): one report for everyone, rebuilt at most every 30 s.
  { method: 'GET', url: '/api/vs/status', cls: 'read' },
  { method: 'GET', url: '/api/vs/status/feed', cls: 'read' },
  // What a visitor sends the owner (routes/reports.ts): the feedback form and client error reports.
  // POSTs, so the site's exact Origin; `write` here, and much tighter limits of their own in the route.
  // Feedback is a chat (ops/feedbackThreads.ts): a screenshot's upload, the thread, the poll for the owner's
  // replies, and a screenshot back - each behind the thread's token (Authorization), never in the URL.
  { method: 'POST', url: '/api/vs/feedback', cls: 'write' },
  { method: 'POST', url: '/api/vs/feedback/upload', cls: 'write' },
  { method: 'POST', url: '/api/vs/feedback/thread', cls: 'write' },
  { method: 'POST', url: '/api/vs/feedback/poll', cls: 'write' },
  { method: 'POST', url: '/api/vs/feedback/unread', cls: 'write' },
  { method: 'GET', url: '/api/vs/feedback/image', cls: 'read' },
  // A wallet's signature for its feedback chat (ops/feedbackAuth.ts).
  { method: 'POST', url: '/api/vs/feedback/session', cls: 'auth' },
  // A signed-in wallet's inbox: its browser-run algos' and copies' notices (ops/inbox.ts, routes/reports.ts).
  { method: 'POST', url: '/api/vs/inbox/add', cls: 'write' },
  { method: 'POST', url: '/api/vs/inbox/list', cls: 'write' },
  // User Telegram alerts & announcements (routes/tgAlerts.ts, ops/tgAlerts.ts).
  { method: 'GET', url: '/api/vs/alerts/telegram/me', cls: 'read' },
  { method: 'POST', url: '/api/vs/alerts/telegram/link', cls: 'write' },
  { method: 'POST', url: '/api/vs/alerts/telegram/prefs', cls: 'write' },
  { method: 'POST', url: '/api/vs/alerts/telegram/test', cls: 'write' },
  { method: 'POST', url: '/api/vs/alerts/telegram/unlink', cls: 'write' },
  { method: 'GET', url: '/api/vs/announcements', cls: 'read' },
  // Internal executor notice push for real-time Telegram alerts (requires X-Internal-Token; 404 without it).
  { method: 'POST', url: '/api/vs/internal/tg-notice', cls: 'write', internal: true },
  { method: 'POST', url: '/api/vs/client-errors', cls: 'write' },
  // The app's own analytics, sent only after the visitor allowed it (routes/analytics.ts, ops/analyticsModel.ts).
  { method: 'POST', url: '/api/vs/a', cls: 'write' },
  // A wallet's username (routes/profiles.ts): the two reads, the first name, a signed change (tighter limit in the route).
  { method: 'GET', url: '/api/vs/profile', cls: 'read' },
  { method: 'GET', url: '/api/vs/username/check', cls: 'read' },
  { method: 'POST', url: '/api/vs/username', cls: 'write' },
  { method: 'POST', url: '/api/vs/username/change', cls: 'write' },
  // Published ValueDesk indexes (routes/vdIndexes.ts): the list, one index and an index's picture by its hash from
  // indexes.db, a wallet's signed publish (with the picture's checked bytes) and take-down (tighter limit in the route).
  // No upstream call.
  { method: 'GET', url: '/api/vs/indexes', cls: 'read' },
  { method: 'GET', url: '/api/vs/indexes/:id', cls: 'read' },
  { method: 'GET', url: '/api/vs/indexes/image/:hash', cls: 'read' },
  { method: 'POST', url: '/api/vs/indexes/publish', cls: 'write' },
  { method: 'POST', url: '/api/vs/indexes/unpublish', cls: 'write' },
  // Referrals and fee credits (routes/invites.ts): a SoDEX code's check, a wallet's credits, a signed join.
  { method: 'GET', url: '/api/vs/invites/check', cls: 'read' },
  { method: 'GET', url: '/api/vs/invites/me', cls: 'read' },
  { method: 'POST', url: '/api/vs/invites/join', cls: 'write' },
  // SoPoints sign-in relay (routes/pointsAuth.ts): SoDEX's nonce and the signed sign-in text, nothing else.
  { method: 'POST', url: '/api/vs/sodex-auth/nonce', cls: 'auth' },
  { method: 'POST', url: '/api/vs/sodex-auth/verify', cls: 'auth' },
  // The SoPoints week log (routes/sopointsLog.ts): a signed-in wallet's weeks as SoDEX answered them.
  { method: 'POST', url: '/api/vs/sopoints/log', cls: 'write' },
  // The SoPoints estimate (routes/sopointsEstimate.ts): weeks priced by the model that stays on this server.
  { method: 'POST', url: '/api/vs/sopoints/estimate', cls: 'write' },
  // ValueChain NFT floors (routes/nftFloors.ts): valuemint.store's summary and open listings, read every ten minutes.
  { method: 'GET', url: '/api/vs/nft/floors', cls: 'upstream' },
  // SSI index quote (routes/ssiQuote.ts): one call to SoDEX's Wealth host for a maker's signed order.
  { method: 'POST', url: '/api/vs/wealth/ssi-quote', cls: 'upstream' },
  // Fund info (routes/wealthInfo.ts): SoDEX's CMS, keystone's holdings and quote, a vault's detail, each cached in the
  // route (5 to 60 minutes), so most answers cost no upstream call; a new fund or language can.
  { method: 'GET', url: '/api/vs/wealth/info', cls: 'upstream' },
  // USDC Earn's daily share price (routes/wealthInfo.ts): one Morpho call an hour at most, cached in the route.
  { method: 'GET', url: '/api/vs/wealth/history', cls: 'read' },
  // What sodex.com lists (routes/wealthInfo.ts): from the same cached CMS file as the fund info.
  { method: 'GET', url: '/api/vs/wealth/listing', cls: 'read' },
  // The builder fee a wallet owes, signed (routes/builder.ts, docs/BUILDER-TIERS.md §3). Asking is a
  // read of this server's own ledger and one signature. A hint is what later costs SoDEX reads from
  // this server's address, so a request that carries one counts as `upstream` too.
  { method: 'GET', url: '/api/vs/builder/terms', cls: 'read', upstreamWhen: ['hint'] },
  // One wallet's counted builder volume, for the copy executor on the other server (routes/builder.ts).
  // Internal: without its own token it is a 404 even past the gate.
  { method: 'GET', url: '/api/vs/builder/volume', cls: 'read' },
  // Whether a wallet is on the beta list, for the executor's live-bot gate (routes/builder.ts). Internal, as above.
  { method: 'GET', url: '/api/vs/builder/beta', cls: 'read' },
  // Whether one wallet is on the beta list, for the page (routes/builder.ts): what it offers, never what runs.
  { method: 'GET', url: '/api/vs/beta/listed', cls: 'read' },
  // Bots (routes/valuedesk.ts, routes/builder.ts): what a new maker bot would pay per market, the market
  // conditions board, and one wallet's VIP progress. About markets or one asked-for wallet, nobody else.
  { method: 'GET', url: '/api/vs/bots/markets', cls: 'read' },
  { method: 'GET', url: '/api/vs/bots/regime', cls: 'read' },
  { method: 'GET', url: '/api/vs/bots/vip', cls: 'read' },
  // Whether real bots are open for every wallet (routes/builder.ts): one switch, nobody's data.
  { method: 'GET', url: '/api/vs/bots/access', cls: 'read' },
  // The VIP box on demand (routes/builder.ts, ops/vipBox.ts): starts the stopped VIP machine, says how far it is. EC2 is
  // asked at most every 3 s and started at most every 20 s, whoever asks.
  { method: 'GET', url: '/api/vs/vip/wake', cls: 'upstream' },
  // Deep links by SoDEX account id: the index's leaderboard map, on-chain as a fallback.
  { method: 'GET', url: '/api/feed/account', cls: 'upstream' },
  // Global, not per-user (until the web reads alpha-biz directly).
  { method: 'GET', url: '/api/external/maintenance/status', cls: 'read' },
  { method: 'GET', url: '/api/external/announcements', cls: 'read' },
  { method: 'GET', url: '/api/external/announcements/:id', cls: 'upstream' },
  // The owner's admin suite (routes/admin.ts), served on dev.valuedesk.so: a 404 while no admin
  // password is set on this server; otherwise the builder wallet's signature + the password for a
  // 24 h session, and a fresh signature for each write.
  { method: 'POST', url: '/api/admin/session', cls: 'admin' },
  { method: 'POST', url: '/api/admin/me', cls: 'admin' },
  { method: 'POST', url: '/api/admin/signout', cls: 'admin' },
  { method: 'POST', url: '/api/admin/sessions/revoke', cls: 'admin' },
  { method: 'POST', url: '/api/admin/tickets', cls: 'admin' },
  { method: 'POST', url: '/api/admin/ticket', cls: 'admin' },
  { method: 'POST', url: '/api/admin/ticket/image', cls: 'admin' },
  { method: 'POST', url: '/api/admin/ticket/reply', cls: 'admin' },
  { method: 'POST', url: '/api/admin/ticket/status', cls: 'admin' },
  { method: 'POST', url: '/api/admin/builder', cls: 'admin' },
  { method: 'POST', url: '/api/admin/users', cls: 'admin' },
  { method: 'POST', url: '/api/admin/analytics', cls: 'admin' },
  { method: 'POST', url: '/api/admin/overview', cls: 'admin' },
  { method: 'POST', url: '/api/admin/status', cls: 'admin' },
  { method: 'POST', url: '/api/admin/audit', cls: 'admin' },
  { method: 'POST', url: '/api/admin/page-error', cls: 'admin' },
  { method: 'POST', url: '/api/admin/beta', cls: 'admin' },
  { method: 'POST', url: '/api/admin/beta/add', cls: 'admin' },
  { method: 'POST', url: '/api/admin/beta/remove', cls: 'admin' },
  { method: 'POST', url: '/api/admin/board', cls: 'admin' },
  { method: 'POST', url: '/api/admin/board/add', cls: 'admin' },
  { method: 'POST', url: '/api/admin/board/move', cls: 'admin' },
  // Bots & servers (2026-11-08) and the fee programs: registered in routes/admin.ts but missing here, so production
  // answered 404 and the dev page said "the internal token is missing" (2026-11-10). hosted.test.ts now checks both lists.
  { method: 'POST', url: '/api/admin/infra', cls: 'admin' },
  { method: 'POST', url: '/api/admin/fees', cls: 'admin' },
  { method: 'POST', url: '/api/admin/fees/add', cls: 'admin' },
  { method: 'POST', url: '/api/admin/fees/end', cls: 'admin' },
  { method: 'POST', url: '/api/admin/fees/lookup', cls: 'admin' },
  { method: 'POST', url: '/api/admin/codes', cls: 'admin' },
  { method: 'POST', url: '/api/admin/codes/add', cls: 'admin' },
  { method: 'POST', url: '/api/admin/codes/remove', cls: 'admin' },
  { method: 'POST', url: '/api/admin/announce', cls: 'admin' },
  // The beta channel's sign-in (routes/beta.ts): registered by the beta API only (VALUESCAN_CHANNEL=beta),
  // a 404 on the main one. A listed wallet's BetaSignIn for a 7-day token (beta/gate.ts).
  { method: 'POST', url: '/api/beta/session', cls: 'auth' },
  { method: 'GET', url: '/api/beta/me', cls: 'read' },
];

/**
 * Answered ONLY to a caller on this instance (isOnInstanceRequest) - the health
 * check and an operator's curl - and never part of the public list above:
 * through the proxy these are a 404 like any unknown path, so the public
 * surface stays exactly HOSTED_ROUTES.
 *
 * Why not public: even a minimal health view tells an attacker, live, how the
 * indexer is coping with what they send. Why not the index file instead: a
 * monitor that opens the database needs write access to its directory (a WAL
 * reader writes the -shm file) and knowledge of the store's schema.
 *
 * No origin secret is asked of these: the caller is identified by where it
 * is, and a monitor should not have to hold the credential that gets past the
 * edge. The body is numbers and booleans only (indexerHealth), so a proxy that
 * relays without marking its requests leaks nothing that matters.
 */
export const ON_INSTANCE_ROUTES: readonly HostedRoute[] = [
  { method: 'GET', url: '/api/vs/index/health', cls: 'read' },
];

// --- configuration ---------------------------------------------------------------

export interface HostedLimits {
  /** Per client, every allowed request. */
  read: Limit;
  /** Per client, requests that can cost upstream calls. */
  upstream: Limit;
  /** Per client, `auth` routes (a wallet's sign-in). */
  auth: Limit;
  /** All clients together, `auth` routes. */
  authGlobal: Limit;
  /** Per client, `write` routes (what a visitor sends). */
  write: Limit;
}

export interface HostedConfig {
  enabled: boolean;
  /** Passed to Fastify's `trustProxy`: false, a hop count, or proxy addresses/CIDRs. */
  trustProxy: false | number | string[];
  /**
   * The accepted values of ORIGIN_SECRET_HEADER. Empty: not enforced. Otherwise
   * every request but /api/health must carry ONE of them. One value in normal
   * operation, two while the secret is rotated (parseOriginSecrets).
   */
  originSecrets: readonly string[];
  limits: HostedLimits;
}

export const ORIGIN_SECRET_HEADER = 'x-origin-verify';
export const MIN_ORIGIN_SECRET_LENGTH = 32;
/** The current value and the next one, with room for a rotation that overlaps another. */
export const MAX_ORIGIN_SECRETS = 4;

const MINUTE = 60_000;
export const DEFAULT_LIMITS: HostedLimits = {
  read: { max: 600, windowMs: MINUTE },
  upstream: { max: 120, windowMs: MINUTE },
  auth: { max: 20, windowMs: MINUTE },
  authGlobal: { max: 300, windowMs: MINUTE },
  write: { max: 120, windowMs: MINUTE },
};

const OFF: HostedConfig = { enabled: false, trustProxy: false, originSecrets: [], limits: DEFAULT_LIMITS };

/**
 * VALUESCAN_TRUST_PROXY -> Fastify `trustProxy`.
 *
 *   unset, 0, false, off, none   use the socket address (no proxy believed)
 *   1..9                         trust that many proxy hops in front of this
 *                                process (CloudFront straight to the box: 1)
 *   a,b/24,loopback              trust X-Forwarded-For only when the peer is
 *                                one of these (Caddy on the same box: loopback)
 *
 * `true`, `*` and `all` are refused: believing X-Forwarded-For from anyone
 * lets every client choose its own rate-limit key.
 */
export function parseTrustProxy(raw: string | undefined): false | number | string[] {
  const v = (raw ?? '').trim();
  if (!v || /^(0|false|off|no|none)$/i.test(v)) return false;
  if (/^(true|\*|all|yes|on)$/i.test(v)) {
    throw new Error(
      'VALUESCAN_TRUST_PROXY must name the proxy (addresses/CIDRs, e.g. "loopback") or a hop count - trusting every peer lets clients forge their address',
    );
  }
  if (/^\d+$/.test(v)) {
    const n = Number(v);
    if (n < 1 || n > 9) throw new Error('VALUESCAN_TRUST_PROXY hop count must be 1..9');
    return n;
  }
  const list = v.split(',').map((s) => s.trim()).filter(Boolean);
  for (const item of list) {
    if (!isProxySpec(item)) throw new Error(`VALUESCAN_TRUST_PROXY: "${item}" is not an IP address, a CIDR or loopback/linklocal/uniquelocal`);
  }
  return list;
}

/**
 * The config as Fastify's `trustProxy` option takes it: a hop count becomes
 * "trust the first N addresses counted from the socket" (the socket peer is
 * hop 0), an address list the comma-separated form Fastify compiles itself.
 */
export function fastifyTrustProxy(tp: HostedConfig['trustProxy']): boolean | string | ((address: string, hop: number) => boolean) {
  if (tp === false) return false;
  if (typeof tp === 'number') return (_address: string, hop: number) => hop < tp;
  return tp.join(',');
}

function isProxySpec(s: string): boolean {
  if (s === 'loopback' || s === 'linklocal' || s === 'uniquelocal') return true;
  const slash = s.indexOf('/');
  if (slash < 0) return isIP(s) !== 0;
  const ip = s.slice(0, slash);
  const bits = s.slice(slash + 1);
  const fam = isIP(ip);
  if (!fam || !/^\d{1,3}$/.test(bits)) return false;
  return Number(bits) <= (fam === 4 ? 32 : 128);
}

function perMinute(name: string, raw: string, dflt: Limit): Limit {
  if (!raw) return dflt;
  if (!/^\d{1,7}$/.test(raw) || Number(raw) < 1) throw new Error(`${name} must be a positive whole number of requests per minute`);
  return { max: Number(raw), windowMs: MINUTE };
}

/**
 * VALUESCAN_ORIGIN_SECRET -> the accepted secrets.
 *
 *   unset                 not enforced
 *   <secret>              the normal case
 *   <current>,<next>      while the secret is rotated: the server accepts both, so
 *                         it does not matter in which order - or how slowly - the
 *                         edge switches from one to the other. Remove the old value
 *                         once the edge sends the new one everywhere.
 *
 * Anything else stops the boot rather than weakening the gate: an empty entry
 * (a stray comma must never read as "no secret"), a value under 32 characters,
 * one that could not travel in a header (visible ASCII only; a comma separates),
 * or more than MAX_ORIGIN_SECRETS values (old ones are to be removed, not kept).
 * No message quotes a value: this text reaches the log.
 */
export function parseOriginSecrets(raw: string | undefined): string[] {
  const v = (raw ?? '').trim();
  if (!v) return [];
  const list = v.split(',').map((s) => s.trim());
  if (list.some((s) => !s)) throw new Error('VALUESCAN_ORIGIN_SECRET has an empty entry - remove the stray comma');
  if (list.some((s) => s.length < MIN_ORIGIN_SECRET_LENGTH)) {
    throw new Error(`VALUESCAN_ORIGIN_SECRET must be at least ${MIN_ORIGIN_SECRET_LENGTH} characters (each value, when several are listed)`);
  }
  if (list.some((s) => !/^[\x21-\x7e]+$/.test(s))) {
    throw new Error('VALUESCAN_ORIGIN_SECRET may only hold visible ASCII characters, without spaces (it travels in a header)');
  }
  const unique = [...new Set(list)];
  if (unique.length > MAX_ORIGIN_SECRETS) {
    throw new Error(`VALUESCAN_ORIGIN_SECRET lists more than ${MAX_ORIGIN_SECRETS} values - remove the ones no longer in use`);
  }
  return unique;
}

/**
 * The hosted configuration. With VALUESCAN_HOSTED unset nothing else is read,
 * so a stray or malformed hosted variable can never change local dev.
 */
export function hostedConfigFromEnv(env: Readonly<Record<string, string | undefined>>): HostedConfig {
  const get = (k: string): string => env[k]?.trim() ?? '';
  if (get('VALUESCAN_HOSTED') !== '1') return OFF;
  return {
    enabled: true,
    trustProxy: parseTrustProxy(get('VALUESCAN_TRUST_PROXY')),
    originSecrets: parseOriginSecrets(get('VALUESCAN_ORIGIN_SECRET')),
    limits: {
      read: perMinute('VALUESCAN_RATE_READ_PER_MIN', get('VALUESCAN_RATE_READ_PER_MIN'), DEFAULT_LIMITS.read),
      upstream: perMinute('VALUESCAN_RATE_UPSTREAM_PER_MIN', get('VALUESCAN_RATE_UPSTREAM_PER_MIN'), DEFAULT_LIMITS.upstream),
      auth: perMinute('VALUESCAN_RATE_AUTH_PER_MIN', get('VALUESCAN_RATE_AUTH_PER_MIN'), DEFAULT_LIMITS.auth),
      authGlobal: perMinute('VALUESCAN_RATE_AUTH_GLOBAL_PER_MIN', get('VALUESCAN_RATE_AUTH_GLOBAL_PER_MIN'), DEFAULT_LIMITS.authGlobal),
      write: perMinute('VALUESCAN_RATE_WRITE_PER_MIN', get('VALUESCAN_RATE_WRITE_PER_MIN'), DEFAULT_LIMITS.write),
    },
  };
}

/** The configured site origins, normalised; throws on anything that is not a bare http(s) origin. */
export function siteOriginsFrom(list: readonly string[]): string[] {
  return list.map((raw) => {
    const o = normaliseOrigin(raw);
    if (!o) throw new Error(`site origin "${raw}" is not an http(s) origin (scheme://host[:port], nothing after it)`);
    return o;
  });
}

// --- client identity ---------------------------------------------------------------

/**
 * The rate-limit key for a client address. IPv4 as is (an IPv4-mapped IPv6
 * address counts as its IPv4); IPv6 by /64, because one subscriber is normally
 * handed a whole /64 and could otherwise rotate through it address by address.
 */
export function clientKey(ip: string | undefined): string {
  let a = (ip ?? '').trim();
  if (!a) return 'unknown';
  if (/^::ffff:/i.test(a) && isIP(a.slice(7)) === 4) a = a.slice(7);
  if (isIP(a) === 6) return `${ipv6Prefix64(a)}::/64`;
  return a;
}

function ipv6Prefix64(addr: string): string {
  const zone = addr.indexOf('%');
  const a = zone >= 0 ? addr.slice(0, zone) : addr;
  const width = (parts: string[]) => parts.reduce((n, p) => n + (p.includes('.') ? 2 : 1), 0);
  let groups: string[];
  const gap = a.indexOf('::');
  if (gap >= 0) {
    const head = a.slice(0, gap) ? a.slice(0, gap).split(':') : [];
    const tail = a.slice(gap + 2) ? a.slice(gap + 2).split(':') : [];
    groups = [...head, ...Array<string>(Math.max(0, 8 - width(head) - width(tail))).fill('0'), ...tail];
  } else {
    groups = a.split(':');
  }
  return groups
    .slice(0, 4)
    .map((g) => (g.includes('.') ? '0' : (Number.parseInt(g, 16) || 0).toString(16)))
    .join(':');
}

// --- the origin secret -----------------------------------------------------------------

const sha256 = (s: string): Buffer => createHash('sha256').update(s).digest();

/** The accepted secrets as the gate compares them: hashed once, not per request. */
export const originSecretDigests = (secrets: readonly string[]): Buffer[] => secrets.map(sha256);

/**
 * Whether the presented header is one of the accepted secrets.
 *
 * Constant-time on purpose. Both sides are hashed, so their lengths do not
 * matter; each comparison is timingSafeEqual; and EVERY accepted value is
 * compared, match or not - no early exit that would tell a caller which entry
 * matched, or that the first one did not. The header must be exactly one
 * value: a client that holds the whole list sends one entry of it.
 */
export function originSecretAccepted(got: unknown, digests: readonly Buffer[]): boolean {
  if (typeof got !== 'string' || !got) return false;
  const presented = sha256(got);
  let ok = false;
  for (const d of digests) {
    const same = timingSafeEqual(presented, d);
    ok = ok || same;
  }
  return ok;
}

// --- a caller on this instance ---------------------------------------------------------

/** 127.0.0.0/8 or ::1 (an IPv4-mapped IPv6 address counts as its IPv4). */
export function isLoopbackAddress(addr: string | undefined): boolean {
  let a = (addr ?? '').trim().toLowerCase();
  if (a.startsWith('::ffff:') && isIP(a.slice(7)) === 4) a = a.slice(7);
  if (isIP(a) === 4) return a.startsWith('127.');
  return a === '::1' || a === '0:0:0:0:0:0:0:1';
}

/** A Host header that names this server by a loopback name: 127.x.x.x, localhost or [::1], any port. */
export function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string') return false;
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/.exec(host.trim().toLowerCase());
  if (!m) return false;
  const name = m[1]!;
  if (name === 'localhost') return true;
  return isLoopbackAddress(name.startsWith('[') ? name.slice(1, -1) : name);
}

/**
 * Headers a relaying proxy puts on what it forwards. Caddy's reverse_proxy
 * always sets the three X-Forwarded-* ones; CloudFront adds Via, X-Amz-Cf-Id
 * and X-Forwarded-For; the rest are other proxies' and CDNs' equivalents.
 */
const RELAY_HEADERS: ReadonlySet<string> = new Set([
  'forwarded', 'via', 'x-real-ip', 'x-client-ip', 'true-client-ip', 'cdn-loop',
  'x-amz-cf-id', 'x-amzn-trace-id', 'cf-connecting-ip', 'cf-ray', 'fastly-client-ip', 'x-envoy-external-address',
]);
const isRelayHeader = (name: string): boolean => name.startsWith('x-forwarded-') || name.startsWith('cloudfront-') || RELAY_HEADERS.has(name);

/**
 * Whether a request started on this instance: a process here that opened the
 * socket itself, not something a proxy passed on.
 *
 *   - the TCP peer is loopback. The SOCKET's address, never req.ip: that one is
 *     derived from X-Forwarded-For and is whatever the trusted hops say;
 *   - it carries no header a relaying proxy adds. In production every request
 *     from the internet arrives from Caddy on loopback, and Caddy marks each one;
 *   - it names the server by a loopback name. What Caddy forwards keeps the
 *     public Host.
 *
 * A proxy on the instance that relayed WITHOUT marking its requests would make
 * the whole internet look local. It would equally hand every client the same
 * rate-limit key (docs/deploy/SECURITY-HEADERS.md 2.3), and all this unlocks is
 * ON_INSTANCE_ROUTES, whose bodies are harmless by construction.
 */
export function isOnInstanceRequest(peer: string | undefined, headers: Readonly<Record<string, unknown>>): boolean {
  if (!isLoopbackAddress(peer)) return false;
  if (!isLoopbackHost(headers.host)) return false;
  return !Object.keys(headers).some((h) => isRelayHeader(h.toLowerCase()));
}

// --- the gate ------------------------------------------------------------------------

export function hostedRoute(method: string, pattern: string | undefined, routes: readonly HostedRoute[] = HOSTED_ROUTES): HostedRoute | null {
  if (!pattern) return null;
  const m = method === 'HEAD' ? 'GET' : method;
  return routes.find((r) => r.method === m && r.url === pattern) ?? null;
}

/** The rate-limit buckets one request is counted in. */
export function limitsFor(
  route: HostedRoute,
  query: unknown,
  limits: HostedLimits,
  who: string,
): Array<{ key: string; limit: Limit }> {
  if (route.cls === 'auth') {
    return [
      { key: `auth|${who}`, limit: limits.auth },
      // Each sign-in its own global budget: a flood of bad signatures on one sign-in
      // cannot lock the owner out of another (security pass 2026-10-27).
      { key: `auth|*|${route.url}`, limit: limits.authGlobal },
    ];
  }
  if (route.cls === 'write') {
    return [
      { key: `read|${who}`, limit: limits.read },
      { key: `write|${who}`, limit: limits.write },
    ];
  }
  const q = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
  const upstream = route.cls === 'upstream' || (route.upstreamWhen ?? []).some((k) => typeof q[k] === 'string' && (q[k] as string).trim() !== '');
  return [
    { key: `read|${who}`, limit: limits.read },
    ...(upstream ? [{ key: `upstream|${who}`, limit: limits.upstream }] : []),
  ];
}

const repeatedParam = (query: unknown): string | null => {
  if (!query || typeof query !== 'object') return null;
  for (const [k, v] of Object.entries(query as Record<string, unknown>)) if (Array.isArray(v)) return k;
  return null;
};

export interface GateOptions {
  cfg: HostedConfig;
  /** Normalised site origins (siteOriginsFrom). */
  site: readonly string[];
  /** The admin suite's origins (admin/auth.ts adminOriginsFrom): the only ones an `admin` route takes. None: those routes refuse every POST. */
  admin?: readonly string[];
  routes?: readonly HostedRoute[];
  /** Routes answered to a caller on this instance only (default ON_INSTANCE_ROUTES). */
  onInstance?: readonly HostedRoute[];
  limiter?: KeyedLimiter;
  /** Where the minute's count of 429s goes (LimitedCount), when there were any. */
  log?: (obj: Record<string, unknown>, msg: string) => void;
}

/**
 * The per-client limits' refusals, counted (2026-11-18, maps F13: many phones can share one carrier address, and every
 * one of them counts against the same `read|<address>` bucket). Numbers only - never an address: per limit class, how
 * many 429s, from how many clients, the most from one client, and the route patterns refused most. `flush` gives the
 * minute's count and starts the next; the gate logs it once a minute when there was any, so whether the limits bite
 * real users (many clients with a few each) or one runaway (one client with all of them) can be read from the journal.
 */
export class LimitedCount {
  private byClass = new Map<string, number>();
  private byClient = new Map<string, number>();
  private byRoute = new Map<string, number>();
  /** Since the start, per class. */
  readonly total: Record<string, number> = {};

  note(cls: string, client: string, route: string): void {
    this.byClass.set(cls, (this.byClass.get(cls) ?? 0) + 1);
    // Bounded: a flood of addresses counts as many clients without holding them all.
    if (this.byClient.size < 10_000 || this.byClient.has(client)) this.byClient.set(client, (this.byClient.get(client) ?? 0) + 1);
    this.byRoute.set(route, (this.byRoute.get(route) ?? 0) + 1);
    this.total[cls] = (this.total[cls] ?? 0) + 1;
  }

  flush(): { refused: Record<string, number>; clients: number; mostFromOne: number; routes: Array<[string, number]> } | null {
    if (!this.byClass.size) return null;
    const out = {
      refused: Object.fromEntries(this.byClass),
      clients: this.byClient.size,
      mostFromOne: Math.max(0, ...this.byClient.values()),
      routes: [...this.byRoute].sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
    this.byClass.clear();
    this.byClient.clear();
    this.byRoute.clear();
    return out;
  }
}

/**
 * Which request gates a server installs. Hosted: the hosted gate (origin secret, allow-list, the
 * site's - or the admin suite's - Origin); otherwise the loopback gate (local origins, local token).
 * Never both: the loopback gate knows only the site's origins, so on a hosted server it refused
 * every admin route ("origin not allowed" on dev.valuedesk.so, 2026-11-02). The beta lock comes
 * on top of either; a local beta server runs without the loopback gate, as it always has.
 */
export function gatesFor(o: { hosted: boolean; beta: boolean }): { hosted: boolean; beta: boolean; loopback: boolean } {
  return { hosted: o.hosted, beta: o.beta, loopback: !o.hosted && !o.beta };
}

/**
 * Install the hosted gate: origin secret, allow-list, input shape, site
 * origin for state-changing routes, then the per-client limits. CORS preflights
 * pass through to @fastify/cors, which answers them for the site origins only.
 *
 * A request that started on this instance may also reach ON_INSTANCE_ROUTES,
 * without the origin secret. For every other caller those are a 403 without
 * the secret and a 404 with it - exactly what a path that does not exist gets.
 */
export function installHostedGate(app: FastifyInstance, o: GateOptions): KeyedLimiter {
  const limiter = o.limiter ?? new KeyedLimiter();
  const routes = o.routes ?? HOSTED_ROUTES;
  const onInstance = o.onInstance ?? ON_INSTANCE_ROUTES;
  const secrets = originSecretDigests(o.cfg.originSecrets);
  const limited = new LimitedCount();
  if (o.log) {
    const log = o.log;
    const every = setInterval(() => {
      const m = limited.flush();
      if (m) log({ ...m, total: { ...limited.total } }, 'hosted gate: requests refused by the per-client limits in the last minute');
    }, 60_000);
    every.unref?.();
    app.addHook('onClose', async () => clearInterval(every));
  }
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'OPTIONS') return;
    const pattern = req.routeOptions?.url;
    const local = isOnInstanceRequest(req.raw.socket?.remoteAddress, req.headers) ? hostedRoute(req.method, pattern, onInstance) : null;
    // The live heatmap's WebSocket comes straight from the browser (Vercel's functions hold no socket):
    // Caddy passes it without the secret, and the route checks the site Origin (routes/liqWs.ts).
    if (!local && secrets.length && pattern !== '/api/health' && pattern !== '/ws/liq' && !originSecretAccepted(req.headers[ORIGIN_SECRET_HEADER], secrets)) {
      return reply.code(403).send({ error: 'forbidden', source: 'server' });
    }
    const route = local ?? hostedRoute(req.method, pattern, routes);
    if (!route) return reply.code(404).send({ error: 'not found', source: 'server' });
    const repeated = repeatedParam(req.query);
    if (repeated) return reply.code(400).send({ error: `query parameter "${repeated}" is repeated`, source: 'validation' });
    const internalCall = route.internal === true
      && req.headers.origin === undefined
      && typeof req.headers['x-internal-token'] === 'string'
      && req.headers['x-internal-token'].length > 0;
    if (route.method === 'POST' && !internalCall && !isSiteOrigin(req.headers.origin, route.cls === 'admin' ? o.admin ?? [] : o.site)) {
      return reply.code(403).send({ error: 'origin not allowed', source: 'server' });
    }
    const who = clientKey(req.ip);
    for (const { key, limit } of limitsFor(route, req.query, o.cfg.limits, who)) {
      const wait = limiter.take(key, limit);
      if (wait !== null) {
        limited.note(key.slice(0, key.indexOf('|')), who, route.url);
        reply.header('Retry-After', String(wait));
        return reply.code(429).send({ error: `too many requests - wait ${wait}s`, source: 'server' });
      }
    }
  });
  return limiter;
}

// --- custodial routes ------------------------------------------------------------------

/**
 * Custodial routes: this process minting, holding or using a trading key
 * (config.ts, SERVER_SIGNING). Trading happens in the browser now; with server
 * signing off - the default, and always in hosted mode - these answer 410 and
 * say where it went, so a server can never hold a key that trades or moves
 * funds.
 */
export const SERVER_SIGNING_PATHS: readonly RegExp[] = [
  /^\/api\/session(\/|$)/,
  /^\/api\/wallet\/(enable|permissions|apikey)(\/|$)/,
  /^\/api\/trade\//,
  /^\/api\/money\/(elevat|transfer\/|withdraw)/,
];

export const isServerSigningPath = (path: string): boolean => SERVER_SIGNING_PATHS.some((re) => re.test(path));

/**
 * Whether a request reaches a custodial route. BOTH the raw path and the route
 * pattern the router matched are checked: the router matches the
 * percent-DECODED path, so `/api/%73ession/import` reaches the handler for
 * `/api/session/import` while its raw URL matches no pattern above. That is
 * exactly how the 410 used to be bypassed.
 */
export function isServerSigningRequest(rawUrl: string, routePattern: string | undefined): boolean {
  return isServerSigningPath(rawUrl.split('?')[0] ?? '') || (routePattern !== undefined && isServerSigningPath(routePattern));
}

export function installServerSigningGate(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (!isServerSigningRequest(req.url, req.routeOptions?.url)) return;
    return reply.code(410).send({
      error: 'This server does not hold trading keys. Trading keys are created and used in your browser.',
      source: 'server',
      hint: 'Enable trading in the app. VALUETRADE_SERVER_SIGNING=1 turns server-side signing back on for a local, single-user setup only.',
    });
  });
}

// --- the indexer's health, for monitoring ------------------------------------------------

/** What /api/vs/index/health answers: numbers and booleans, nothing else. */
export interface IndexerHealth {
  /** When the indexer last published its status (ms since the epoch); it does so every 30 s. */
  at: number | null;
  /** venue -> its trade stream is connected. */
  streams: Record<string, boolean>;
  /** The event loop's worst delay: within the last minute, and since the indexer started. */
  loopLagMs: { lastMinute: number | null; sinceStart: number | null };
  /** lane -> its counts (a lane is one upstream budget's work queue). */
  lanes: Record<string, { queued: number | null; done: number | null; failed: number | null; backoffMs: number | null }>;
  /** When the boards were last built, and how long that took. Null: not yet. */
  lastBuildAt: number | null;
  lastBuildMs: number | null;
  /**
   * The indexer has recorded an error since it started (it keeps the last one,
   * so this stays true). The text stays in its own log.
   */
  errorSinceStart: boolean;
  /**
   * The liquidation heatmap's engine: whether every book is priced into it, how many changed
   * accounts wait, when it last wrote the levels the API falls back on (null: not since its
   * start), and when it started. Null: the indexer runs no cohorts.
   */
  liq: {
    ready: boolean; pending: number | null; nowAt: number | null; since: number | null;
    /**
     * Per venue, the books' largest size on one side of a coin against the venue's open interest,
     * in percent (cohortTracker.ts checkOi; over 105 is reconciled). Absent before 2026-10-30.
     */
    oiPct?: Record<string, number | null>;
  } | null;
  /** Write steps queued and not run yet (the indexer's flushBacklog). Null: not published. */
  flushBacklog: number | null;
  /**
   * How current each dataset is, in ms as of `at` (what each figure is and its target: ops/statusModel.ts
   * FRESH_TARGETS). Null for a figure the indexer does not publish (one older than 2026-11-09 has no liqStep, flow
   * or writes) or has none of yet (no heatmap write, no trade, no build since its start).
   */
  fresh: Record<Exclude<FreshId, 'hl'>, number | null>;
}

/** A venue or lane name. Never an address (0x...), a path or anything long. */
const HEALTH_NAME = /^[a-z][a-z0-9_]{0,23}$/;
const HEALTH_MAX_NAMES = 16;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const amount = (v: unknown): number | null => {
  const n = finite(v);
  return n === null ? null : Math.max(0, Math.round(n));
};
const stamp = (v: unknown): number | null => {
  const n = finite(v);
  return n !== null && n > 0 ? Math.round(n) : null;
};

function namedEntries(v: unknown): Array<[string, unknown]> {
  if (!isRecord(v)) return [];
  return Object.entries(v).filter(([k]) => HEALTH_NAME.test(k)).slice(0, HEALTH_MAX_NAMES);
}

/**
 * The indexer's status (the `indexer_status` row its worker publishes) reduced
 * to what monitoring needs: which streams are up, the loop lag, each lane's
 * counts, the last build.
 *
 * A PROJECTION, not a filter: every field is picked by name and rebuilt as a
 * number or a boolean, so nothing else can leave with it - not the wallet a
 * lane is working on, not an error's text (they name addresses and URLs), not
 * a pid, a path or a budget - whatever the indexer adds to its status later.
 * Null when there is no status to read.
 */
export function indexerHealth(status: unknown): IndexerHealth | null {
  if (!isRecord(status)) return null;
  // `sockets` is the live connection; an older indexer only published `streams`.
  const up = isRecord(status.sockets) ? status.sockets : status.streams;
  const lag = isRecord(status.loopLagMs) ? status.loopLagMs : {};
  const streams: IndexerHealth['streams'] = {};
  // The indexer publishes since-when a stream is up, or null while it is down.
  for (const [venue, v] of namedEntries(up)) streams[venue] = Boolean(v);
  const lanes: IndexerHealth['lanes'] = {};
  for (const [name, v] of namedEntries(status.lanes)) {
    const l = isRecord(v) ? v : {};
    lanes[name] = { queued: amount(l.queued), done: amount(l.done), failed: amount(l.failed), backoffMs: amount(l.backoffMs) };
  }
  return {
    at: stamp(status.at),
    streams,
    loopLagMs: { lastMinute: amount(lag.lastMinute), sinceStart: amount(lag.sinceStart) },
    lanes,
    // Its own last build, or with none yet in this process, when the newest board was written.
    lastBuildAt: stamp(status.lastBuildAt) || stamp(status.boardsAt),
    lastBuildMs: amount(status.lastBuildMs),
    errorSinceStart: Boolean(status.lastError),
    liq: liqHealth(status.cohorts),
    flushBacklog: amount(status.flushBacklog),
    fresh: freshHealth(status),
  };
}

/** The heatmap's levels are written every 2 min (cohortTracker.ts LIQ_NOW_MS); a history step rides on that write. */
const LIQ_WRITE_MS = 2 * 60_000;
/** The liquidation history's and the cohorts' step (cohortTracker.ts LIQ_STEP_MS, SERIES_STEP_MS). */
const STEP_MS = 15 * 60_000;

function freshHealth(status: Record<string, unknown>): IndexerHealth['fresh'] {
  const at = stamp(status.at);
  const cohorts = isRecord(status.cohorts) ? status.cohorts : {};
  const liq = isRecord(cohorts.liq) ? cohorts.liq : {};
  const flow = isRecord(status.flow) ? status.flow : {};
  // From a time to `at`; from when the next is due to `at` (0 before it is due). Null without either.
  const since = (t: number | null): number | null => (at !== null && t !== null ? Math.max(0, at - t) : null);
  const late = (due: number | null): number | null => (at !== null && due !== null ? Math.max(0, at - due) : null);
  const nowAt = stamp(liq.nowAt);
  const stepT = stamp(liq.stepT);
  const seriesT = stamp(cohorts.lastSeriesT);
  return {
    liqNow: late(nowAt === null ? null : nowAt + LIQ_WRITE_MS),
    liqStep: late(stepT === null ? null : stepT + STEP_MS + LIQ_WRITE_MS),
    flow: since(stamp(flow.newestT)),
    writes: amount(status.flushOldestMs),
    cohorts: late(seriesT === null ? null : seriesT + STEP_MS),
    // The same age the probe judges (ops/status.ts indexerState): this process's build, else the last process's (a new
    // process before its first build shows that one's boards), else the newest board on disk.
    boards: since(stamp(status.lastBuildAt) || stamp(status.prevBuildAt) || stamp(status.boardsAt)),
  };
}

function liqHealth(cohorts: unknown): IndexerHealth['liq'] {
  const liq = isRecord(cohorts) && isRecord(cohorts.liq) ? cohorts.liq : null;
  if (!liq) return null;
  const live = isRecord(liq.live) ? liq.live : {};
  const out: NonNullable<IndexerHealth['liq']> = { ready: live.ready === true, pending: amount(live.pending), nowAt: stamp(liq.nowAt), since: stamp(liq.since) };
  const oi = isRecord(liq.oi) && isRecord(liq.oi.venues) ? liq.oi.venues : null;
  if (oi) {
    out.oiPct = {};
    for (const [venue, v] of namedEntries(oi)) out.oiPct[venue] = amount(isRecord(v) && typeof v.worst === 'number' ? v.worst * 100 : null);
  }
  return out;
}

// --- response headers --------------------------------------------------------------------

/**
 * Added to every API response in hosted mode, on top of the headers every mode
 * sends (index.ts). JSON only ever: nothing may frame it, run in it or load
 * from it, and a browser that has seen it over HTTPS keeps using HTTPS.
 */
export const HOSTED_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
