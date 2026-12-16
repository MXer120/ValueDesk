import { createLogger, defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromAppOrigin } from './src/devOrigin';
import { thirdPartyLicences } from './tools/licenses.mjs';
import { i18nParts } from './tools/i18n-parts.mjs';
import { routePreload } from './tools/route-preload.mjs';
import { bootShell } from './tools/boot-shell.mjs';
import { hoverMedia } from './tools/hover-media.mjs';

/**
 * The local API token, injected into proxied requests from the app itself.
 *
 * Deliberately read HERE and not exposed to the app: if this were a `define` or
 * a VITE_ env var it would be in the bundle, and any XSS in our own UI could
 * lift it. Injecting it in the proxy means page JavaScript never holds the
 * credential that authorises writes - the browser's own same-origin rules keep
 * it out of reach, and the token only ever exists in this Node process and the
 * backend.
 *
 * Read lazily and re-read on miss, because the backend mints the file at boot
 * and `npm run dev` starts both processes at once - on a first-ever run the
 * file may not exist yet when Vite starts.
 */
function tokenPath(): string {
  const override = process.env.VALUETRADE_LOCAL_TOKEN_FILE?.trim();
  if (override) return override;
  const base =
    platform() === 'win32'
      ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
      : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  const dir = platform() === 'win32' ? 'Valuescan' : 'valuescan';
  return join(base, dir, 'local-api.token');
}

let cachedToken: string | null = null;
function localToken(): string | null {
  if (cachedToken) return cachedToken;
  const p = tokenPath();
  if (!existsSync(p)) return null;
  const hex = readFileSync(p, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  cachedToken = hex.toLowerCase();
  return cachedToken;
}

const TOKEN_HEADER = 'x-valuetrade-token';

/*
 * ...and only to the app's own requests (security audit W-04): src/devOrigin.ts
 * says which. Its origin is this server's REAL port, recorded by the plugin
 * below, so a dev server that moved to 5181 because 5180 was taken still works.
 */
const appPorts = new Set<number>();
const recordPort = (addr: string | AddressInfo | null | undefined): void => {
  if (addr && typeof addr === 'object') appPorts.add(addr.port);
};
const trackAppOrigin = (): Plugin => ({
  name: 'valuedesk:app-origin',
  configureServer(server) {
    appPorts.add(server.config.server.port ?? 5180);
    server.httpServer?.on('listening', () => recordPort(server.httpServer?.address()));
  },
  configurePreviewServer(server) {
    appPorts.add(server.config.preview.port ?? 4173);
    server.httpServer.on('listening', () => recordPort(server.httpServer.address()));
  },
});
const mayCarryToken = (headers: IncomingHttpHeaders): boolean => fromAppOrigin(headers, appPorts);

/*
 * THE PALETTE'S CHUNKS are announced by the built theme-boot.js now, on a device with a keyboard only (App.tsx
 * holds the first render for them there, not on a touch phone): tools/boot-shell.mjs.
 */

// `npm run dev` starts the backend and this dev server together, so every
// startup - and every tsx-watch restart after an edit - opens a window where
// the backend is briefly gone and the proxy throws ECONNREFUSED/ECONNRESET at
// whatever request lands in it. Vite's proxyMiddleware logs every one of
// those unconditionally, and it attaches that logging AFTER calling a proxy
// entry's own `configure` hook - so a `configure`-based error listener runs
// but can't stop Vite's own log line from also firing. Filtering it out of
// the logger itself is the only hook that actually works. Real backend-down
// state already surfaces through the app's own error UI (accountFeeds.ts et
// al.), so this loses no signal, only the noise.
const logger = createLogger();
const logError = logger.error.bind(logger);
logger.error = (msg, options) => {
  if (/(?:http|ws) proxy error/.test(msg)) return;
  logError(msg, options);
};

/** The local API's port: 8797, or another checkout's (VALUETRADE_DEV_API_PORT) when two run side by side. */
const DEV_API_PORT = /^\d{2,5}$/.test(process.env.VALUETRADE_DEV_API_PORT ?? '') ? process.env.VALUETRADE_DEV_API_PORT : '8797';

/**
 * VALUETRADE_DEV_API=prod: localhost on production's data (owner 2026-11-07: "for localhost i also just want to use
 * the production indexer"). /api and /api/copy go to www.valuedesk.so as the site's own requests do (Vercel adds the
 * origin secret and the viewer's country), the live heatmap socket to the instance. No local API or indexer runs (the
 * local one held 5 GB). The local token is never sent there.
 */
const DEV_PROD = process.env.VALUETRADE_DEV_API === 'prod';
const PROD_SITE = 'https://www.valuedesk.so';
const PROD_WS = 'wss://161-97-154-121.sslip.io';

/**
 * The build's name in client error reports and feedback (src/buildInfo.ts): the
 * commit Vercel builds (deploy/vercel/build.sh), else the minute of the build.
 * Public, like everything else in the bundle.
 */
const buildId = (): string => {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (sha && /^[0-9a-f]{7,40}$/i.test(sha)) return sha.slice(0, 12);
  return `local-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
};

/** The second build (tools/build-admin.mjs): the admin page alone, added to the site's dist. */
const ADMIN_PAGE = process.env.VS_WEB_PAGE === 'admin';

/**
 * Dev only (VS_BOTS_FIXTURES=<dir>): the Bots section's market estimates from a saved answer of the real computation
 * (apps/server flow/botMarkets.ts over production's recorded trades), since a laptop's API has no trade history to
 * compute them from. Serves <dir>/bm-24h.json and bm-7d.json at /api/vs/bots/markets (and <dir>/latency.json at
 * /api/copy/v1/bots/latency with VS_BOTS_LATENCY=1). Never in a build.
 */
/**
 * Dev only (VS_DEV_TEST_EXECUTOR=http://127.0.0.1:18799, the tunnel to the AWS test box): while that executor answers,
 * /api/copy goes there instead of production, so a live test (the test wallet's bots on the test box) shows on
 * localhost with its real volume, PnL, fees and orders (owner 2026-11-08: "fix the data sync"). Probed every 5 s;
 * when the tunnel is down, requests fall through to the usual proxy (production). Never in a build.
 */
function devTestExecutor(): Plugin {
  const base = process.env.VS_DEV_TEST_EXECUTOR?.trim();
  return {
    name: 'vs-dev-test-executor',
    apply: 'serve',
    configureServer(server) {
      if (!base || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) return;
      const target = new URL(base);
      let up = false;
      // The first probe's answer, waited for by the requests that arrive before it (a page loaded with the dev server
      // went to production for its first reads, then to the test box: two executors, two sign-ins).
      const probe = (): Promise<void> => new Promise((done) => {
        const q = httpRequest({ host: target.hostname, port: target.port, path: '/api/copy/v1/info', method: 'GET', timeout: 2500 }, (res) => { up = res.statusCode === 200; res.resume(); res.on('end', () => done()); res.on('error', () => done()); });
        q.on('timeout', () => { up = false; q.destroy(); done(); });
        q.on('error', () => { up = false; done(); });
        q.end();
      });
      const first = probe();
      const timer = setInterval(() => { void probe(); }, 5000);
      server.httpServer?.on('close', () => clearInterval(timer));
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/copy/')) return next();
        void first.then(() => {
          if (!up) return next();
          const headers = { ...req.headers, host: target.host };
          delete headers[TOKEN_HEADER];
          const out = httpRequest({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (pres) => {
            res.writeHead(pres.statusCode ?? 502, { ...pres.headers, 'x-vs-dev-executor': 'test' });
            pres.pipe(res);
            // The test box broke off mid-answer: the browser's response ends too, never left hanging.
            pres.on('error', () => res.destroy());
            pres.on('aborted', () => res.destroy());
          });
          out.on('error', () => {
            up = false;
            if (!res.headersSent) { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: 'the test executor did not answer' })); }
            else res.destroy();
          });
          // The browser went away (a closed tab, an aborted read): the request to the test box stops as well.
          res.on('close', () => { if (!res.writableFinished) out.destroy(); });
          req.pipe(out);
        });
      });
    },
  };
}

/**
 * Dev only: /api/vs/invites to the local referral routes (apps/server/tools/invites-dev.ts, 127.0.0.1:18797, or
 * VS_DEV_INVITES) while they answer - localhost on production's data otherwise has no referrals until they are released.
 * Probed every 5 s; when it is down the request goes on to the usual proxy. Never in a build.
 */
function devInvites(): Plugin {
  const base = process.env.VS_DEV_INVITES?.trim() || (DEV_PROD ? 'http://127.0.0.1:18797' : '');
  return {
    name: 'vs-dev-invites',
    apply: 'serve',
    configureServer(server) {
      if (!base || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) return;
      const target = new URL(base);
      let up = false;
      const probe = (): Promise<void> => new Promise((done) => {
        const q = httpRequest({ host: target.hostname, port: target.port, path: '/api/vs/invites/check?code=PROBE', method: 'GET', timeout: 2000 }, (res) => { up = res.statusCode === 200; res.resume(); res.on('end', () => done()); res.on('error', () => done()); });
        q.on('timeout', () => { up = false; q.destroy(); done(); });
        q.on('error', () => { up = false; done(); });
        q.end();
      });
      const first = probe();
      const timer = setInterval(() => { void probe(); }, 5000);
      server.httpServer?.on('close', () => clearInterval(timer));
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/vs/invites/')) return next();
        void first.then(() => {
          if (!up) {
            // Never a join on production's data from a laptop (2026-11-25: the UI specs' throwaway wallets became real referrals).
            if (!DEV_PROD || req.method === 'GET') return next();
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: 'sodex-silent', error: 'localhost joins only with the local referral routes (start "invites-dev")' }));
            return;
          }
          const headers = { ...req.headers, host: target.host };
          delete headers[TOKEN_HEADER];
          const out = httpRequest({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (pres) => {
            res.writeHead(pres.statusCode ?? 502, { ...pres.headers, 'x-vs-dev-invites': 'local' });
            pres.pipe(res);
            pres.on('error', () => res.destroy());
          });
          out.on('error', () => {
            up = false;
            if (!res.headersSent) { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: 'the local referral routes did not answer' })); }
            else res.destroy();
          });
          res.on('close', () => { if (!res.writableFinished) out.destroy(); });
          req.pipe(out);
        });
      });
    },
  };
}

/**
 * Dev only: POST /api/vs/sodex-auth/nonce|verify answered here by the server's own relay code
 * (apps/server/tools/pointsAuth-dev.ts -> src/routes/pointsAuth.ts), so the SoPoints sign-in works on localhost before
 * the relay is released; production's API answered 405 (owner 2026-11-16). Never in a build.
 */
function devSodexAuth(): Plugin {
  return {
    name: 'vs-dev-sodex-auth',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/pointsAuth-dev.ts', import.meta.url));
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'POST' || !req.url || !/^\/api\/vs\/sodex-auth\/(nonce|verify)$/.test(req.url)) return next();
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 16_384) req.destroy(); });
        req.on('end', () => {
          void server.ssrLoadModule(file)
            .then((m) => (m as { handle: (u: string, b: string, ip: string) => Promise<{ status: number; body: string }> }).handle(req.url!, body, req.socket.remoteAddress ?? '127.0.0.1'))
            .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('x-vs-dev-sodex-auth', 'local'); res.end(r.body); })
            .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: `local relay: ${e.message}` })); });
        });
      });
    },
  };
}

/**
 * Dev only: GET /api/vs/nft/floors answered here by the server's own route (apps/server/tools/nftFloors-dev.ts ->
 * src/routes/nftFloors.ts), so localhost values ValueChain NFTs before the route is released. Never in a build.
 */
function devNftFloors(): Plugin {
  return {
    name: 'vs-dev-nft-floors',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/nftFloors-dev.ts', import.meta.url));
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' || req.url !== '/api/vs/nft/floors') return next();
        void server.ssrLoadModule(file).then((m) => (m as { handle: (u: string) => Promise<{ status: number; body: string; cache: string }> }).handle(req.url!))
          .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', r.cache); res.end(r.body); })
          .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: `local floors: ${e.message}` })); });
      });
    },
  };
}

/**
 * Dev only: the Blind Box routes answered here by the server's own code (apps/server/tools/lottery-dev.ts): the
 * signed-in relay (GET /api/vs/sodex/lottery/u/*, POST .../u/box/open|merge, .../u/treasure/open, the user's own
 * Authorization passed) and the reward history (GET /api/vs/sodex/lottery/rewards), so localhost opens and merges
 * before they are released. Never in a build.
 */
function devLottery(): Plugin {
  return {
    name: 'vs-dev-lottery',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/lottery-dev.ts', import.meta.url));
      type Dev = { handle: (m: string, u: string, b: string, a: string | undefined, ip: string) => Promise<{ status: number; body: string; cache: string }> };
      server.middlewares.use((req, res, next) => {
        const u = req.url ?? '';
        const mine = (req.method === 'GET' && (u.startsWith('/api/vs/sodex/lottery/u/') || u === '/api/vs/sodex/lottery/rewards'))
          || (req.method === 'POST' && /^\/api\/vs\/sodex\/lottery\/u\/(box\/open|box\/merge|treasure\/open)$/.test(u));
        if (!mine) return next();
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 65_536) req.destroy(); });
        req.on('end', () => {
          const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
          void server.ssrLoadModule(file).then((m) => (m as Dev).handle(req.method!, u, body, auth, req.socket.remoteAddress ?? '127.0.0.1'))
            .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', r.cache); res.end(r.body); })
            .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ code: -1, msg: `local lottery: ${e.message}` })); });
        });
      });
    },
  };
}

/**
 * Dev only: POST /api/vs/sopoints/estimate answered here by the server's own route (apps/server/tools/
 * sopointsEstimate-dev.ts -> src/routes/sopointsEstimate.ts) with the private model file on this laptop, so localhost
 * has SoPoints estimates before the route is released. Without the file the request goes on to the usual proxy.
 * Never in a build.
 */
function devSopointsEstimate(): Plugin {
  return {
    name: 'vs-dev-sopoints-estimate',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/sopointsEstimate-dev.ts', import.meta.url));
      type Dev = { hasModel: () => boolean; handle: (u: string, b: string, ip: string) => Promise<{ status: number; body: string }> };
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'POST' || req.url !== '/api/vs/sopoints/estimate') return next();
        void server.ssrLoadModule(file).then((m) => {
          const dev = m as Dev;
          if (!dev.hasModel()) return next();
          let body = '';
          req.on('data', (c: Buffer) => { body += c; if (body.length > 32_768) req.destroy(); });
          req.on('end', () => {
            void dev.handle(req.url!, body, req.socket.remoteAddress ?? '127.0.0.1')
              .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('x-vs-dev-sopoints', 'local'); res.end(r.body); })
              .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: `local estimate: ${e.message}` })); });
          });
        }).catch(() => next());
      });
    },
  };
}

/**
 * Dev only: POST /api/vs/wealth/ssi-quote answered here by the server's own route (apps/server/tools/ssiQuote-dev.ts ->
 * src/routes/ssiQuote.ts), so localhost on production's data can buy ANT Believers Index before the route is released.
 * Never in a build.
 */
function devSsiQuote(): Plugin {
  return {
    name: 'vs-dev-ssi-quote',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/ssiQuote-dev.ts', import.meta.url));
      type Dev = { handle: (u: string, b: string, ip: string) => Promise<{ status: number; body: string }> };
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'POST' || req.url !== '/api/vs/wealth/ssi-quote') return next();
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 4096) req.destroy(); });
        req.on('end', () => {
          void server.ssrLoadModule(file)
            .then((m) => (m as Dev).handle(req.url!, body, req.socket.remoteAddress ?? '127.0.0.1'))
            .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('x-vs-dev-ssi', 'local'); res.end(r.body); })
            .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: `local ssi quote: ${e.message}` })); });
        });
      });
    },
  };
}

/**
 * Dev only: the Wealth page's fund info relay and published indexes (apps/server/tools/wealthRoutes-dev.ts), served
 * here because production does not have them yet; published indexes go to a laptop database of their own.
 */
function devWealthRoutes(): Plugin {
  return {
    name: 'vs-dev-wealth-routes',
    apply: 'serve',
    configureServer(server) {
      const file = fileURLToPath(new URL('../server/tools/wealthRoutes-dev.ts', import.meta.url));
      type Dev = { handle: (m: string, u: string, b: string, ip: string) => Promise<{ status: number; body: string | Buffer; headers: Record<string, string> }> };
      server.middlewares.use((req, res, next) => {
        if (!req.url || !/^\/api\/vs\/(wealth\/(info|history|listing)|indexes)(\/|\?|$)/.test(req.url) || (req.method !== 'GET' && req.method !== 'POST')) return next();
        let body = '';
        req.on('data', (c: Buffer) => { body += c; if (body.length > 170_000) req.destroy(); }); // a publish carries its picture (160 KiB)
        req.on('end', () => {
          void server.ssrLoadModule(file)
            .then((m) => (m as Dev).handle(req.method!, req.url!, body, req.socket.remoteAddress ?? '127.0.0.1'))
            .then((r) => { res.statusCode = r.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('x-vs-dev-wealth', 'local'); for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v); res.end(r.body); })
            .catch((e: Error) => { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: `local wealth route: ${e.message}` })); });
        });
      });
    },
  };
}

function botsFixtures(): Plugin {
  const dir = process.env.VS_BOTS_FIXTURES?.trim();
  return {
    name: 'vs-bots-fixtures',
    apply: 'serve',
    configureServer(server) {
      if (!dir) return;
      server.middlewares.use((req, res, next) => {
        // The executor's latency too, when VS_BOTS_LATENCY=1: a real series saved from the test box's live runs (a
        // laptop's executor sends no order to SoDEX, so its chart is empty).
        if (req.url?.startsWith('/api/copy/v1/bots/latency') && process.env.VS_BOTS_LATENCY === '1' && existsSync(join(dir, 'latency.json'))) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(readFileSync(join(dir, 'latency.json')));
        }
        // The regime board (Explore): <dir>/regime.json holds one answer per 'SYMBOL|window' and 'ALL|window' (make-recorded.ts:
        // the server's own code over server 2's recorded prints).
        // On production's data (VALUETRADE_DEV_API=prod) the board and the estimates are production's, live: the files are a
        // frozen night (owner 2026-11-10: "0 datapoints of today on the chart").
        if (DEV_PROD && (req.url?.startsWith('/api/vs/bots/regime') || req.url?.startsWith('/api/vs/bots/markets'))) return next();
        if (req.url?.startsWith('/api/vs/bots/regime') && existsSync(join(dir, 'regime.json'))) {
          const q = new URL(req.url, 'http://x').searchParams;
          const sym = (q.get('symbol') ?? 'ALL').toUpperCase();
          const win = q.get('window') ?? '7d';
          const all = JSON.parse(readFileSync(join(dir, 'regime.json'), 'utf8')) as Record<string, unknown>;
          const hit = all[`${sym}|${win}`] ?? all[sym] ?? { ok: true, at: Date.now(), symbol: sym, window: win, markets: (all[`ALL|${win}`] as { markets?: string[] } | undefined)?.markets ?? [], hours: [] };
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(JSON.stringify(hit));
        }
        if (!req.url?.startsWith('/api/vs/bots/markets')) return next();
        const asked = new URL(req.url, 'http://x').searchParams.get('window');
        const w = asked === '7d' || asked === '6h' || asked === '1h' ? asked : '24h';
        const f = join(dir, `bm-${w}.json`);
        if (!existsSync(f)) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(readFileSync(f));
      });
    },
  };
}

/**
 * Dev only (VALUETRADE_DEV_API=prod): serves /api/vs/announcements (live SoDEX announcements + sample ValueDesk/maint
 * items) and /api/vs/alerts/telegram/* interactively on localhost before Server 1 deploys the new routes. Never in a build.
 */
function devTgAlerts(): Plugin {
  return {
    name: 'vs-dev-tg-alerts',
    apply: 'serve',
    configureServer(server) {
      if (!DEV_PROD) return;
      // Read server-only local secrets from apps/web/.env.local (gitignored, never exposed to client bundle).
      const localEnv: Record<string, string> = {};
      try {
        const p = fileURLToPath(new URL('./.env.local', import.meta.url));
        if (existsSync(p)) {
          for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
            const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
            if (m && m[1] && !line.trimStart().startsWith('#')) localEnv[m[1]] = m[2]!.replace(/^['"]|['"]$/g, '');
          }
        }
      } catch { /* ignore */ }
      const envVal = (k: string) => process.env[k]?.trim() || localEnv[k]?.trim() || '';
      const devToken = () => envVal('USER_TELEGRAM_BOT_TOKEN') || envVal('ALERT_TELEGRAM_TOKEN');
      let discoveredBotUser: string | null = envVal('USER_TELEGRAM_BOT_USERNAME').replace(/^@/, '') || null;
      const devConfigured = () => /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/.test(devToken());

      const defaultPrefs = () => ({
        enabled: true,
        bots: { failed: true, stopped: true, paused: true, ended: true, closedOutside: true, keyExpiry: true, vip: true },
        trading: { copyCritical: true, copyStatus: true, algo: true },
        account: { deposit: true, withdraw: true, minUsd: 0 },
        announcements: { valuedesk: true, sodex: true, sodexMaint: true },
        custom: { minGrade: 'info', includePaper: false, markets: [], quietHours: { enabled: false, startHourUtc: 22, endHourUtc: 7, allowCritical: true } },
      });

      const tgPost = async <T = unknown>(method: string, body: Record<string, unknown>, timeoutMs = 8_000, signal?: AbortSignal): Promise<T | null> => {
        const tok = devToken();
        if (!tok) return null;
        try {
          const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
          const r = await fetch(`https://api.telegram.org/bot${tok}/${method}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: sig,
          });
          const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: T } | null;
          return r.ok && j?.ok ? (j.result ?? null) : null;
        } catch {
          return null;
        }
      };

      const ensureBotUser = async (): Promise<string | null> => {
        if (discoveredBotUser) return discoveredBotUser;
        if (!devConfigured()) return null;
        const me = await tgPost<{ username?: string }>('getMe', {});
        if (me?.username) discoveredBotUser = me.username;
        return discoveredBotUser;
      };

      let annCache: { at: number; items: Array<Record<string, unknown>> } | null = null;
      const refreshAnnouncements = async () => {
        const now = Date.now();
        const base: Array<Record<string, unknown>> = [
          { id: 9001, source: 'valuedesk', extId: 'vd-dev-1', title: 'Spot & Futures OI Hedge Bots Open for Everyone', body: 'Run delta-neutral open-interest hedges on any SoDEX perp with two wallets or against spot collateral.', link: 'https://valuedesk.so/bots', createdAt: now - 35 * 60_000 },
          { id: 9002, source: 'valuedesk', extId: 'vd-dev-2', title: 'Unlimited 7-Day VIP Referrals & 1.0 bp Hosted Algos', body: 'Every invite link now grants 7 days of VIP fees with no weekly limit, and hosted TWAP/VWAP/Chase orders start at 1.0 bp.', link: 'https://valuedesk.so/referrals', createdAt: now - 4 * 3_600_000 },
        ];
        try {
          const r = await fetch('https://alpha-biz.sodex.dev/biz/announcements?page=1&size=8&lang=en', { signal: AbortSignal.timeout(4_000) });
          const j = (await r.json()) as { code?: number; data?: { articles?: Array<{ id?: number; title?: string; createdAt?: number }> } };
          if (j?.code === 0 && Array.isArray(j.data?.articles)) {
            for (const a of j.data.articles.slice(0, 6)) {
              if (!a.id || !a.title) continue;
              const maint = /maint[ae]n|upgrade|downtime|suspen/i.test(a.title);
              base.push({
                id: a.id,
                source: maint ? 'sodex-maint' : 'sodex',
                extId: `sodex:${a.id}`,
                title: a.title,
                body: '',
                link: `https://sodex.com/announcement?id=${a.id}`,
                createdAt: a.createdAt ? a.createdAt * 1000 : now - 86_400_000,
              });
            }
          }
        } catch { /* fallback to base */ }
        annCache = { at: now, items: base.sort((a, b) => Number(b.createdAt) - Number(a.createdAt)) };
        return annCache.items;
      };
      // Pre-warm announcements & bot username on dev server boot
      void refreshAnnouncements();
      void ensureBotUser();

      type DevSub = { chatId: string; username: string | null; firstName: string | null; linkedAt: number; prefs: Record<string, unknown> };
      const stateFile = join(tmpdir(), 'valuedesk-dev-tg-alerts.json');
      const subs = new Map<string, DevSub>();
      const codes = new Map<string, { wallet: string; expiresAt: number }>();
      let pollOffset = 0;

      const loadState = () => {
        try {
          if (!existsSync(stateFile)) return;
          const raw = JSON.parse(readFileSync(stateFile, 'utf8')) as { pollOffset?: number; subs?: Record<string, DevSub> };
          if (typeof raw.pollOffset === 'number' && Number.isFinite(raw.pollOffset)) pollOffset = raw.pollOffset;
          if (raw.subs && typeof raw.subs === 'object') {
            for (const [k, v] of Object.entries(raw.subs)) {
              if (v && typeof v.chatId === 'string') subs.set(k.toLowerCase(), v);
            }
          }
        } catch { /* start fresh */ }
      };
      const saveState = () => {
        try {
          writeFileSync(stateFile, JSON.stringify({ pollOffset, subs: Object.fromEntries(subs.entries()) }, null, 2));
        } catch { /* ignore */ }
      };
      loadState();

      const SITE = 'https://valuedesk.so';
      const connectMarkup = () => ({
        inline_keyboard: [[{ text: '🔗 Connect in ValueDesk ↗', url: `${SITE}/?settings=alerts` }]],
      });
      const welcomeMarkup = () => ({
        inline_keyboard: [
          [{ text: '🤖 Open Bots ↗', url: `${SITE}/bots` }, { text: '📋 Open Copy ↗', url: `${SITE}/copy` }],
          [{ text: '⚙️ Alert settings ↗', url: `${SITE}/?settings=alerts` }, { text: '📊 Status', callback_data: 'tg:status' }],
        ],
      });
      const statusMarkup = (muted: boolean) => ({
        inline_keyboard: [
          [
            muted ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' } : { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
            { text: '⚙️ Alert settings ↗', url: `${SITE}/?settings=alerts` },
          ],
          [{ text: '🤖 Open Bots ↗', url: `${SITE}/bots` }, { text: '📋 Open Copy ↗', url: `${SITE}/copy` }],
        ],
      });
      const testMarkup = (muted: boolean) => ({
        inline_keyboard: [
          [{ text: '🤖 Open Bots ↗', url: `${SITE}/bots` }, { text: '⚙️ Alert settings ↗', url: `${SITE}/?settings=alerts` }],
          [
            { text: '📊 Status', callback_data: 'tg:status' },
            muted ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' } : { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
          ],
          [{ text: '🧪 Try interactive bot controls', callback_data: 'tg:demo' }],
        ],
      });
      const demoBotMarkup = (ref: string, state: 'active' | 'paused' | 'confirm-stop' | 'stopped', wasPaused = false) => {
        if (state === 'stopped') {
          return { inline_keyboard: [[{ text: '📊 View bot ↗', url: `${SITE}/bots` }, { text: '➕ New bot ↗', url: `${SITE}/bots/new` }]] };
        }
        if (state === 'confirm-stop') {
          return {
            inline_keyboard: [
              [{ text: '⚠️ Confirm stop', callback_data: `ba:sc:${ref}` }, { text: 'Cancel', callback_data: `ba:${wasPaused ? 'xp' : 'x'}:${ref}` }],
              [{ text: '📊 Open bot ↗', url: `${SITE}/bots` }],
            ],
          };
        }
        return {
          inline_keyboard: [
            [
              state === 'paused' ? { text: '▶️ Resume bot', callback_data: `ba:r:${ref}` } : { text: '⏸ Pause bot', callback_data: `ba:p:${ref}` },
              { text: '⏹ Stop bot', callback_data: `ba:s:${ref}` },
            ],
            [{ text: '📊 Open bot ↗', url: `${SITE}/bots` }, { text: '🔕 Mute alerts', callback_data: 'tg:mute' }],
          ],
        };
      };

      // Register Telegram "/" command menu on boot so users see every command directly in Telegram.
      if (devConfigured()) {
        void tgPost('setMyCommands', {
          commands: [
            { command: 'status', description: 'Check alert status and linked wallet' },
            { command: 'mute', description: 'Pause Telegram alerts' },
            { command: 'unmute', description: 'Resume Telegram alerts' },
            { command: 'test', description: 'Send a test alert with interactive buttons' },
            { command: 'demo', description: 'Try interactive Pause/Resume/Stop bot buttons' },
            { command: 'help', description: 'Show available commands' },
            { command: 'disconnect', description: 'Unlink this Telegram chat from ValueDesk' },
          ],
        });
      }

      // Live Telegram bot long-poller in dev (instant <150 ms response, just like production!).
      let pollStopped = false;
      const pollAbort = new AbortController();
      type DevTgBtn = { text: string; url?: string; callback_data?: string };
      type DevTgUpdate = {
        update_id?: number;
        message?: { message_id?: number; chat?: { id?: number | string }; from?: { username?: string; first_name?: string }; text?: string };
        callback_query?: { id?: string; data?: string; message?: { message_id?: number; chat?: { id?: number | string }; reply_markup?: { inline_keyboard?: DevTgBtn[][] } } };
      };
      const pollOnce = async (): Promise<boolean> => {
        if (!devConfigured() || pollStopped) return false;
        const updates = await tgPost<DevTgUpdate[]>(
          'getUpdates',
          { offset: pollOffset, timeout: 20, allowed_updates: ['message', 'callback_query'] },
          30_000,
          pollAbort.signal,
        );
        if (!Array.isArray(updates)) return false;
        if (updates.length > 0) {
          for (const u of updates) {
              if (typeof u.update_id === 'number') pollOffset = Math.max(pollOffset, u.update_id + 1);
              if (u.callback_query) {
                const cb = u.callback_query;
                const cbId = cb.id ?? '';
                const data = (cb.data ?? '').trim();
                const chatId = cb.message?.chat?.id !== undefined ? String(cb.message.chat.id) : '';
                const msgId = cb.message?.message_id;
                const found = Array.from(subs.entries()).find(([, s]) => s.chatId === chatId);
                if (!cbId || !chatId) continue;
                if (data === 'tg:demo') {
                  const label = found ? `${found[0].slice(0, 6)}…${found[0].slice(-4)}` : 'Preview wallet';
                  await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'Sent interactive bot preview' });
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: `🟡 ValueDesk Bot [Preview]\nBTC-USD Market Maker — spread widened\nTry Pause, Resume, or 2-tap Stop below.\nWallet: ${label} · ${SITE}/bots`,
                    reply_markup: demoBotMarkup('demo_btc_mm', 'active'),
                  });
                  continue;
                }
                const bm = /^ba:(p|r|s|sc|xp|x):([A-Za-z0-9_-]{1,40})$/.exec(data);
                if (bm && typeof msgId === 'number') {
                  const op = bm[1]!;
                  const ref = bm[2]!;
                  if (op === 'p') {
                    await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: '⏸ Paused BTC-USD Market Maker (preview)' });
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: demoBotMarkup(ref, 'paused') });
                  } else if (op === 'r') {
                    await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: '▶️ Resumed BTC-USD Market Maker (preview)' });
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: demoBotMarkup(ref, 'active') });
                  } else if (op === 's') {
                    const wasPaused = (cb.message?.reply_markup?.inline_keyboard ?? []).some((row) => row.some((b) => b.callback_data === `ba:r:${ref}`));
                    await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'Tap Confirm stop to stop it.' });
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: demoBotMarkup(ref, 'confirm-stop', wasPaused) });
                  } else if (op === 'x' || op === 'xp') {
                    await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'Cancelled' });
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: demoBotMarkup(ref, op === 'xp' ? 'paused' : 'active') });
                  } else if (op === 'sc') {
                    await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: '⏹ Stopped BTC-USD Market Maker (preview)' });
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: demoBotMarkup(ref, 'stopped') });
                    await tgPost('sendMessage', {
                      chat_id: chatId,
                      text: '⏹ Stopped BTC-USD Market Maker (preview) via Telegram.',
                      reply_markup: demoBotMarkup(ref, 'stopped'),
                    });
                  }
                  continue;
                }
                if (!found) {
                  await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'No wallet linked yet. Connect in ValueDesk → Settings → Telegram alerts.', show_alert: true });
                  continue;
                }
                const [w, s] = found;
                if (data === 'tg:status') {
                  await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'Showing alert status' });
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: `ValueDesk Alerts Status\nWallet: ${w.slice(0, 6)}…${w.slice(-4)}\nDelivery: ${s.prefs.enabled ? 'ACTIVE' : 'MUTED'}`,
                    reply_markup: statusMarkup(!s.prefs.enabled),
                  });
                } else if (data === 'tg:mute' || data === 'tg:unmute') {
                  const enable = data === 'tg:unmute';
                  s.prefs.enabled = enable;
                  saveState();
                  await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: enable ? '🔔 Alerts resumed' : '🔕 Alerts muted' });
                  const kb = cb.message?.reply_markup?.inline_keyboard;
                  if (kb && typeof msgId === 'number') {
                    const nextKb = kb.map((row) => row.map((b) =>
                      b.callback_data === 'tg:mute' || b.callback_data === 'tg:unmute'
                        ? (enable ? { text: '🔕 Mute alerts', callback_data: 'tg:mute' } : { text: '🔔 Resume alerts', callback_data: 'tg:unmute' })
                        : b,
                    ));
                    await tgPost('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: { inline_keyboard: nextKb } });
                  }
                } else {
                  await tgPost('answerCallbackQuery', { callback_query_id: cbId, text: 'Done' });
                }
                continue;
              }
              const msg = u.message;
              const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
              const text = (msg?.text ?? '').trim();
              if (!chatId || !text) continue;
              const cmdMatch = /^\/([a-z_]+)(?:@[A-Za-z0-9_]{3,64})?(?:\s+([\s\S]*))?$/i.exec(text);
              if (!cmdMatch) continue;
              const cmd = cmdMatch[1]!.toLowerCase();
              const arg = (cmdMatch[2] ?? '').trim();
              const found = Array.from(subs.entries()).find(([, s]) => s.chatId === chatId);

              if (cmd === 'start') {
                if (arg.startsWith('link_')) {
                  const entry = codes.get(arg);
                  if (entry && Date.now() < entry.expiresAt) {
                    codes.delete(arg);
                    const existing = subs.get(entry.wallet);
                    subs.set(entry.wallet, {
                      chatId,
                      username: msg?.from?.username ?? null,
                      firstName: msg?.from?.first_name ?? null,
                      linkedAt: Date.now(),
                      prefs: existing?.prefs ?? defaultPrefs(),
                    });
                    saveState();
                    await tgPost('sendMessage', {
                      chat_id: chatId,
                      text: `✅ Connected to ValueDesk (${entry.wallet.slice(0, 6)}…${entry.wallet.slice(-4)}).\n\nYour bot, copy, transfer, and SoDEX maintenance alerts are now active. Customize them anytime in Settings → Telegram alerts.\n\nCommands: /status · /mute · /unmute · /test · /demo · /help · /disconnect`,
                      reply_markup: welcomeMarkup(),
                    });
                  } else {
                    await tgPost('sendMessage', {
                      chat_id: chatId,
                      text: 'That link code has expired. Open ValueDesk → Settings → Telegram alerts to generate a fresh QR / link.',
                      reply_markup: connectMarkup(),
                    });
                  }
                } else if (found) {
                  const [w, s] = found;
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: `ValueDesk Alerts is connected to ${w.slice(0, 6)}…${w.slice(-4)} (${s.prefs.enabled ? 'ACTIVE' : 'MUTED'}).\nCommands: /status · /mute · /unmute · /test · /demo · /help · /disconnect`,
                    reply_markup: welcomeMarkup(),
                  });
                } else {
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'Welcome to ValueDesk Alerts!\nTo link your wallet, open ValueDesk → Settings → Telegram alerts and scan the QR code or click Open Telegram.\n\nYou can also try /demo to preview interactive bot controls.',
                    reply_markup: {
                      inline_keyboard: [
                        [{ text: '🔗 Connect in ValueDesk ↗', url: `${SITE}/?settings=alerts` }],
                        [{ text: '🧪 Try interactive bot controls', callback_data: 'tg:demo' }],
                      ],
                    },
                  });
                }
              } else if (cmd === 'demo') {
                const label = found ? `${found[0].slice(0, 6)}…${found[0].slice(-4)}` : 'Preview wallet';
                await tgPost('sendMessage', {
                  chat_id: chatId,
                  text: `🟡 ValueDesk Bot [Preview]\nBTC-USD Market Maker — spread widened\nTry Pause, Resume, or 2-tap Stop below.\nWallet: ${label} · ${SITE}/bots`,
                  reply_markup: demoBotMarkup('demo_btc_mm', 'active'),
                });
              } else if (cmd === 'help') {
                await tgPost('sendMessage', {
                  chat_id: chatId,
                  text: `ValueDesk Alerts Commands:\n/status — Check linked wallet & delivery status\n/mute — Pause Telegram alerts\n/unmute — Resume Telegram alerts\n/test — Send a test alert\n/demo — Try interactive Pause/Resume/Stop bot buttons\n/disconnect — Unlink this chat`,
                  reply_markup: found ? welcomeMarkup() : connectMarkup(),
                });
              } else if (cmd === 'status') {
                if (!found) {
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'No wallet linked yet. Open ValueDesk → Settings → Telegram alerts to connect.',
                    reply_markup: connectMarkup(),
                  });
                } else {
                  const [w, s] = found;
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: `ValueDesk Alerts Status\nWallet: ${w.slice(0, 6)}…${w.slice(-4)}\nDelivery: ${s.prefs.enabled ? 'ACTIVE' : 'MUTED'}`,
                    reply_markup: statusMarkup(!s.prefs.enabled),
                  });
                }
              } else if (cmd === 'mute' || cmd === 'unmute') {
                if (!found) {
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'No wallet linked yet. Open ValueDesk → Settings → Telegram alerts to connect.',
                    reply_markup: connectMarkup(),
                  });
                } else {
                  const [, s] = found;
                  const enable = cmd === 'unmute';
                  s.prefs.enabled = enable;
                  saveState();
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: enable ? '🔔 ValueDesk alerts resumed.' : '🔕 ValueDesk alerts muted. Tap below or send /unmute anytime to resume.',
                    reply_markup: statusMarkup(!enable),
                  });
                }
              } else if (cmd === 'test') {
                if (!found) {
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'No wallet linked yet. Open ValueDesk → Settings → Telegram alerts to connect.',
                    reply_markup: connectMarkup(),
                  });
                } else {
                  const [w, s] = found;
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: `✅ ValueDesk Test Alert\nYour Telegram alerts are connected and working!\nWallet: ${w.slice(0, 6)}…${w.slice(-4)} · ${SITE}/?settings=alerts`,
                    reply_markup: testMarkup(!s.prefs.enabled),
                  });
                }
              } else if (cmd === 'stop' || cmd === 'disconnect') {
                if (!found) {
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'No wallet was linked to this chat.',
                    reply_markup: connectMarkup(),
                  });
                } else {
                  subs.delete(found[0]);
                  saveState();
                  await tgPost('sendMessage', {
                    chat_id: chatId,
                    text: 'Disconnected from ValueDesk alerts.',
                    reply_markup: { inline_keyboard: [[{ text: '🔗 Reconnect in ValueDesk ↗', url: `${SITE}/?settings=alerts` }]] },
                  });
                }
              } else {
                await tgPost('sendMessage', {
                  chat_id: chatId,
                  text: `Unknown command /${cmd}.\nTry /status, /mute, /unmute, /test, /demo, /help, or /disconnect.`,
                  reply_markup: found ? welcomeMarkup() : connectMarkup(),
                });
              }
          }
          saveState();
        }
        return true;
      };
      if (devConfigured()) {
        let retryMs = 2_000;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        const loop = async () => {
          if (pollStopped) return;
          const ok = await pollOnce().catch(() => false);
          retryMs = ok ? 2_000 : Math.min(retryMs * 2, 30_000);
          if (!pollStopped) {
            retryTimer = setTimeout(() => void loop(), ok ? 0 : retryMs);
            retryTimer.unref?.();
          }
        };
        void loop();
        server.httpServer?.on('close', () => {
          pollStopped = true;
          pollAbort.abort();
          if (retryTimer) clearTimeout(retryTimer);
        });
      }

      const readBody = (req: NodeJS.ReadableStream): Promise<Record<string, unknown>> =>
        new Promise((resolve) => {
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>); }
            catch { resolve({}); }
          });
        });
      const walletFrom = (h: string | undefined): string | null => {
        const m = /^Bearer (0x[0-9a-f]{40})\./i.exec(h?.trim() ?? '');
        return m ? m[1]!.toLowerCase() : null;
      };
      const send = (res: import('node:http').ServerResponse, code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(body));
      };
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (url.startsWith('/api/vs/announcements')) {
          void (async () => {
            const items = (!annCache || Date.now() - annCache.at > 5 * 60_000) ? await refreshAnnouncements() : annCache.items;
            send(res, 200, { ok: true, announcements: items });
          })();
          return;
        }
        if (!url.startsWith('/api/vs/alerts/telegram/')) return next();
        const w = walletFrom(req.headers.authorization);
        if (!w) return send(res, 401, { ok: false, code: 'wallet', error: 'sign in with your wallet first' });
        if (url === '/api/vs/alerts/telegram/me' && req.method === 'GET') {
          void (async () => {
            const botUsername = await ensureBotUser();
            const sub = subs.get(w) ?? null;
            send(res, 200, {
              ok: true,
              configured: devConfigured(),
              botUsername,
              linked: !!sub,
              subscriber: sub ? { username: sub.username, firstName: sub.firstName, linkedAt: sub.linkedAt, prefs: sub.prefs } : null,
            });
          })();
          return;
        }
        if (url === '/api/vs/alerts/telegram/link' && req.method === 'POST') {
          void (async () => {
            const botUsername = await ensureBotUser();
            const code = `link_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 6)}`;
            const expiresAt = Date.now() + 15 * 60_000;
            codes.set(code, { wallet: w, expiresAt });
            send(res, 200, {
              ok: true, configured: devConfigured(), botUsername, code,
              deepLink: botUsername ? `https://t.me/${botUsername}?start=${code}` : null,
              command: `/start ${code}`,
              expiresAt,
            });
          })();
          return;
        }
        if (url === '/api/vs/alerts/telegram/prefs' && req.method === 'POST') {
          void readBody(req).then((b) => {
            const sub = subs.get(w);
            if (!sub) return send(res, 404, { ok: false, error: 'connect Telegram first' });
            sub.prefs = (b.prefs ?? b) as Record<string, unknown>;
            saveState();
            send(res, 200, { ok: true, prefs: sub.prefs });
          });
          return;
        }
        if (url === '/api/vs/alerts/telegram/test' && req.method === 'POST') {
          void (async () => {
            const sub = subs.get(w);
            if (!sub) return send(res, 404, { ok: false, error: 'connect Telegram first' });
            if (devConfigured() && sub.chatId) {
              const sent = await tgPost('sendMessage', {
                chat_id: sub.chatId,
                text: `✅ ValueDesk Test Alert\nYour Telegram alerts are connected and working!\nWallet: ${w.slice(0, 6)}…${w.slice(-4)} · ${SITE}/?settings=alerts`,
                reply_markup: testMarkup(!sub.prefs.enabled),
              });
              if (!sent) return send(res, 502, { ok: false, error: 'Telegram rejected the message — check you have not blocked the bot.' });
            }
            send(res, 200, { ok: true, sent: true });
          })();
          return;
        }
        if (url === '/api/vs/alerts/telegram/unlink' && req.method === 'POST') {
          subs.delete(w);
          saveState();
          return send(res, 200, { ok: true, linked: false });
        }
        return next();
      });
    },
  };
}

/**
 * The site build's own two: the catalogues in parts, and the landing page's chunks, text and first index reads asked for
 * at once (the reads a page makes in its default view: src/firstReadDefaults.ts, built from the pages' own builders and
 * loaded by the plugin when a build starts - not imported here, so the dev server does not restart on every edit of
 * the modules it uses).
 */
function siteBuildPlugins(): Plugin[] {
  const i18n = i18nParts({ webRoot: fileURLToPath(new URL('.', import.meta.url)) });
  return [i18n, routePreload({ i18n, firstReadsModule: fileURLToPath(new URL('./src/firstReadDefaults.ts', import.meta.url)) })];
}

export default defineConfig({
  customLogger: logger,
  // bootShell after routePreload: it rewrites the theme-boot.js tag routePreload places its own script after.
  plugins: [react(), trackAppOrigin(), ...(ADMIN_PAGE ? [] : siteBuildPlugins()), bootShell({ webRoot: fileURLToPath(new URL('.', import.meta.url)) }), thirdPartyLicences(), devTestExecutor(), devInvites(), devSodexAuth(), devSopointsEstimate(), devNftFloors(), devLottery(), devSsiQuote(), devWealthRoutes(), botsFixtures(), devTgAlerts()],
  define: { __VS_BUILD__: JSON.stringify(buildId()) },
  /* No sticky hover on a touch screen: every rule styling a hovered element is behind @media (hover: hover)
     (tools/hover-media.mjs says which are left as they are, and why). Identical wherever a pointer can hover. */
  css: { postcss: { plugins: [hoverMedia()] } },
  /*
   * The EIP-712 signing layer is SHARED with the backend, not copied.
   *
   * server/src/signing/* and decimal.ts are pure and isomorphic - only @noble,
   * no Node APIs - and their output is pinned byte-for-byte against the official
   * Go SDK by 19 reference vectors. Importing the same files here rather than
   * porting them means the browser signs with code that is already proven, and
   * that a change can never make the two halves disagree silently.
   */
  resolve: {
    alias: {
      '@sign': fileURLToPath(new URL('../server/src', import.meta.url)),
      /*
       * Browser trading signs with packages/sodex-core: pure TypeScript + @noble,
       * byte-identical to the official Go SDK (its test vectors pin that). Imported
       * from source like @sign, so there is no build step between the two.
       */
      '@sodex-core': fileURLToPath(new URL('../../packages/sodex-core/src/index.ts', import.meta.url)),
      /*
       * The copy engine: the same planner, feeds and runtime the hosted and
       * self-hosted executors run (packages/copy-engine), from source.
       */
      '@copy-engine': fileURLToPath(new URL('../../packages/copy-engine/src/index.ts', import.meta.url)),
      /*
       * ONE ONNX RUNTIME BUILD (the Fed live widget's speech worker, components/fedlive/stt.worker.ts). The
       * model runs on the CPU; transformers.js imports ONNX Runtime's WebGPU bundle, which pulled its 26.9 MB
       * asyncify build into every deployment (and the worker was handed the 28.4 MB jsep build on top).
       * The CPU-only bundle has the same API and runs the model with the same results (stt.worker.ts header);
       * its runtime is 14.3 MB. transformers.js is the only importer of this path.
       */
      'onnxruntime-web/webgpu': 'onnxruntime-web/wasm',
    },
    /*
     * ONE React, whatever npm decides to hoist.
     *
     * This is a workspace, so a dependency can land a second physical copy of
     * react in web/node_modules while another resolves the root one. Two copies
     * means two module registries, and the first hook a component calls throws
     * "Invalid hook call ... more than one copy of React" - the whole app renders
     * blank. That is exactly what installing @walletconnect/modal did.
     *
     * `dedupe` makes every importer resolve to the same file regardless of where
     * it sits in the tree, so a future install cannot reintroduce it.
     */
    dedupe: ['react', 'react-dom'],
  },
  /*
   * PRE-BUNDLE APPKIT EXPLICITLY.
   *
   * Vite discovers dependencies by scanning static imports from the entry. AppKit
   * is reached only through a dynamic `import()` inside a function, so the scanner
   * never saw it, never emitted .vite/deps/@reown_appkit.js, and every attempt to
   * load it 504'd with "Outdated Optimize Dep" - which surfaced as a Connect
   * button that did nothing at all.
   *
   * `exclude` is NOT the fix here even though it gets past that error: AppKit
   * pulls in CommonJS transitives (dayjs among them) that have no ESM default
   * export until the optimizer converts them, so serving it raw just moves the
   * failure one module deeper. Naming it in `include` makes the optimizer process
   * it and its whole subtree up front, which is what a dynamic import needs.
   */
  optimizeDeps: {
    include: ['@reown/appkit'],
  },
  server: {
    host: '127.0.0.1',
    /*
     * A git worktree's node_modules are links into the main checkout: their real folders sit outside this root, and
     * Vite refused their files (the self-hosted fonts came back 403, so every page drew in a fallback face). The
     * workspace root as usual, plus wherever the two node_modules really are.
     */
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        ...[fileURLToPath(new URL('./node_modules', import.meta.url)), fileURLToPath(new URL('../../node_modules', import.meta.url))]
          .filter((p) => existsSync(p))
          .map((p) => realpathSync(p)),
      ],
    },
    /*
     * 5173 stays. SoPoints authentication needs an origin Privy's allowlist
     * accepts, and this is not one - but the login is proxied through the
     * backend (server/src/routes/pointsAuth.ts), which sets that origin itself.
     * Pinning the dev server to port 3000 to satisfy a third party's CORS rule
     * would have been a workaround leaking into everyone's local setup.
     */
    port: 5180,
    /*
     * Headers that a <meta> CSP cannot deliver.
     *
     * `frame-ancestors` is ignored inside <meta> - only a real header counts -
     * and framing is what a clickjacking attack on the order and withdrawal
     * confirmations would need. X-Frame-Options covers older browsers.
     *
     * These apply to the DEV server only. Anything serving web/dist in
     * production must send the same set; see DEPLOYMENT.md.
     */
    headers: {
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
    /*
     * No CORS at all (audit W-04). The app is same-origin with this server and
     * never needs it; Vite's default would let any other localhost page read
     * this server's responses.
     */
    cors: false,
    // Proxy keeps the browser same-origin, so there is no CORS preflight on the
    // hot path and the WebSocket upgrade works without extra configuration.
    proxy: DEV_PROD ? {
      // VS_DEV_EXECUTOR=local: production's data with a local executor (apps/executor on 8799), for tests that
      // must not reach the production executor (the Bots e2e). Listed first: the first matching prefix wins.
      // VIP (copy/executor.ts VIP_BASE): the local VIP executor on 8800 (launch config bots-wt-executor-vip), as /api/copy.
      ...(process.env.VS_DEV_EXECUTOR === 'local' ? { '/api/copy-vip': { target: 'http://127.0.0.1:8800', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api\/copy-vip/, '/api/copy') } } : {}),
      ...(process.env.VS_DEV_EXECUTOR === 'local' ? { '/api/copy': { target: 'http://127.0.0.1:8799', changeOrigin: true } } : {}),
      '/api': {
        target: PROD_SITE,
        changeOrigin: true,
        secure: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('origin', PROD_SITE);
            proxyReq.removeHeader(TOKEN_HEADER);
          });
        },
      },
      '/ws': {
        target: PROD_WS,
        ws: true,
        changeOrigin: true,
        secure: true,
        configure: (proxy) => {
          proxy.on('proxyReqWs', (proxyReq) => {
            proxyReq.setHeader('origin', PROD_SITE);
            proxyReq.removeHeader(TOKEN_HEADER);
          });
        },
      },
    } : {
      '/api/copy-vip': {
        target: 'http://127.0.0.1:8800',
        changeOrigin: true,
        rewrite: (p: string) => p.replace(/^\/api\/copy-vip/, '/api/copy'),
      },
      // The copy executor (apps/executor, `npm start` there): hosted, the edge routes these the same way.
      '/api/copy': {
        target: 'http://127.0.0.1:8799',
        changeOrigin: true,
      },
      '/api': {
        target: `http://127.0.0.1:${DEV_API_PORT}`,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            // The beta site's token, as the Vercel function hands it on (deploy/vercel/api-proxy.cjs): its
            // cookie as x-vs-beta. Only a beta API (VALUESCAN_CHANNEL=beta) reads it.
            const beta = /(?:^|;\s*)vs_beta=(0x[0-9a-f]{40}\.\d{13}\.[A-Za-z0-9_-]{43})(?:;|$)/.exec(String(req.headers.cookie ?? ''));
            if (beta) proxyReq.setHeader('x-vs-beta', beta[1]!);
            if (!mayCarryToken(req.headers)) return;
            const t = localToken();
            if (t) proxyReq.setHeader(TOKEN_HEADER, t);
          });
        },
      },
      '/ws': {
        target: `ws://127.0.0.1:${DEV_API_PORT}`,
        ws: true,
        configure: (proxy) => {
          proxy.on('proxyReqWs', (proxyReq, req) => {
            if (!mayCarryToken(req.headers)) return;
            const t = localToken();
            if (t) proxyReq.setHeader(TOKEN_HEADER, t);
          });
        },
      },
    },
  },
  build: {
    // The admin build adds its page to the site's dist; it never empties it.
    emptyOutDir: !ADMIN_PAGE,
    rollupOptions: {
      /*
       * Two pages, built ONE AT A TIME: the site (index.html), then the owner's admin suite
       * (admin.html, src/admin/; served only on dev.valuedesk.so - deploy/vercel/package.mjs
       * ADMIN_HOST) by tools/build-admin.mjs with VS_WEB_PAGE=admin into the same dist.
       * Both in one build (v0.2.112) made Rollup move every stylesheet the two pages share -
       * styles.css among them - into a shared CSS chunk loaded BEFORE the site's own: the
       * cascade order cssOrder.ts pins broke, and styles.css's overrides (meant to come last)
       * lost to the components' rules - the trade page's market strip got its panel border
       * back (owner 2026-11-01). Built alone, the site's CSS is one sheet in its fixed order.
       * The site's key stays `index`, so its entry chunk keeps its name (assets/index-*.js).
       */
      input: ADMIN_PAGE
        ? { admin: fileURLToPath(new URL('./admin.html', import.meta.url)) }
        : { index: fileURLToPath(new URL('./index.html', import.meta.url)) },
      output: {
        /*
         * React in a chunk of its own. It changes far less often than our code,
         * so after a deploy returning visitors keep it from their cache and
         * re-download only the app. The pages themselves are split by App.tsx
         * (dynamic imports); the chart library already loads on demand.
         */
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
  },
});
