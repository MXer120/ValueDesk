/**
 * The VIP box on demand (owner 2026-12-04: "make the vip box only start when someone is using it").
 *
 * The VIP executor's machine (AWS Tokyo, deploy/aws/vip-box) powers itself off once nothing runs there for 30 minutes
 * (vip-idle.sh: no unfinished bot or active copy on either executor, no user request, nobody logged in). This module
 * starts it again when someone needs it: GET /api/vs/vip/wake (routes/vipWake.ts) asks EC2 for the instance's state,
 * starts it when stopped, and says whether the VIP executor answers yet. The web calls it when a VIP request finds the
 * box down (copy/vipWake.ts) and before a move to VIP.
 *
 * Env (server 1, api.local.env): VALUESCAN_VIP_INSTANCE (i-...), VALUESCAN_VIP_REGION (default ap-northeast-1),
 * VALUESCAN_VIP_AWS_KEY_ID + VALUESCAN_VIP_AWS_SECRET (an IAM user allowed ec2:StartInstances on that instance and
 * ec2:DescribeInstances, nothing else), VALUESCAN_ADMIN_VIP_URL (the box's origin, read with the origin secret).
 * Unset: state 'off' (the box is not managed here; it is either always on or not set up).
 *
 * EC2's Query API, signed with AWS Signature Version 4 by hand (node:crypto): no SDK for two calls.
 */
import { createHash, createHmac } from 'node:crypto';

export type VipBoxState = 'ready' | 'starting' | 'stopping' | 'stopped' | 'off' | 'unknown';

export interface VipBoxConfig {
  instance: string;
  region: string;
  keyId: string;
  secret: string;
  /** The box's origin (https://...), its executor under /api/copy/v1. */
  origin: string | null;
  originSecret: string;
}

export function vipBoxConfigFrom(env: Readonly<Record<string, string | undefined>> = process.env): VipBoxConfig | null {
  const instance = env.VALUESCAN_VIP_INSTANCE?.trim() ?? '';
  const keyId = env.VALUESCAN_VIP_AWS_KEY_ID?.trim() ?? '';
  const secret = env.VALUESCAN_VIP_AWS_SECRET?.trim() ?? '';
  if (!/^i-[0-9a-f]{8,17}$/.test(instance) || !keyId || !secret) return null;
  const region = env.VALUESCAN_VIP_REGION?.trim() || 'ap-northeast-1';
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(region)) return null;
  const origin = env.VALUESCAN_ADMIN_VIP_URL?.trim().replace(/\/+$/, '') || null;
  return { instance, region, keyId, secret, origin, originSecret: env.VALUESCAN_ORIGIN_SECRET?.split(',')[0]?.trim() ?? '' };
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (k: Buffer | string, s: string) => createHmac('sha256', k).update(s, 'utf8').digest();

/** RFC 3986 encoding as SigV4 wants it. */
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** A signed EC2 Query API request (POST, form body): the URL, headers and body to send. Exported for the tests. */
export function signEc2(cfg: Pick<VipBoxConfig, 'region' | 'keyId' | 'secret'>, params: Record<string, string>, now = new Date()): { url: string; headers: Record<string, string>; body: string } {
  const host = `ec2.${cfg.region}.amazonaws.com`;
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const body = Object.keys(params).sort().map((k) => `${enc(k)}=${enc(params[k]!)}`).join('&');
  const ctype = 'application/x-www-form-urlencoded; charset=utf-8';
  const signed = 'content-type;host;x-amz-date';
  const canonical = ['POST', '/', '', `content-type:${ctype}`, `host:${host}`, `x-amz-date:${amzDate}`, '', signed, sha256(body)].join('\n');
  const scope = `${day}/${cfg.region}/ec2/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const kDate = hmac(`AWS4${cfg.secret}`, day);
  const kSigning = hmac(hmac(hmac(kDate, cfg.region), 'ec2'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(toSign, 'utf8').digest('hex');
  return {
    url: `https://${host}/`,
    headers: {
      'Content-Type': ctype,
      'X-Amz-Date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
    },
    body,
  };
}

type Fetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** EC2's instance state name out of a DescribeInstances / StartInstances answer (XML), the first one in it. */
export function ec2StateOf(xml: string): string | null {
  const m = /<(?:instanceState|currentState)>\s*<code>\d+<\/code>\s*<name>([a-z-]+)<\/name>/.exec(xml);
  return m ? m[1]! : null;
}

export class VipBox {
  /** The last StartInstances: one per 20 s at most, whoever asks (a public route). */
  private lastStart = 0;
  private cached: { at: number; state: VipBoxState } | null = null;
  private inflight: Promise<VipBoxState> | null = null;

  constructor(
    private readonly cfg: VipBoxConfig | null,
    private readonly fetchFn: Fetch = fetch as unknown as Fetch,
    private readonly now: () => number = Date.now,
    private readonly log: (msg: string, o?: Record<string, unknown>) => void = () => {},
  ) {}

  get managed(): boolean {
    return this.cfg !== null;
  }

  private async ec2(params: Record<string, string>): Promise<string> {
    const r = signEc2(this.cfg!, { ...params, Version: '2016-11-15' }, new Date(this.now()));
    const res = await this.fetchFn(r.url, { method: 'POST', headers: r.headers, body: r.body, signal: AbortSignal.timeout(8_000) });
    const text = await res.text();
    if (!res.ok) {
      const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? `HTTP ${res.status}`;
      throw new Error(`EC2 ${params.Action}: ${code}`);
    }
    return text;
  }

  /** The VIP executor answers its /health through its Caddy (origin secret): the box is up and serving. */
  private async executorUp(): Promise<boolean> {
    if (!this.cfg?.origin) return true;
    try {
      const res = await this.fetchFn(`${this.cfg.origin}/api/copy/v1/health`, {
        headers: { Accept: 'application/json', ...(this.cfg.originSecret ? { 'X-Origin-Verify': this.cfg.originSecret } : {}) },
        signal: AbortSignal.timeout(4_000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Make sure the box runs and say how far it is: 'ready' (the executor answers), 'starting' (EC2 pending or running,
   * the executor not yet up), 'stopping' (it is powering off; the next ask starts it), 'off' (not managed here),
   * 'unknown' (EC2 did not answer). Answers are kept 3 s; asks at the same time share one look.
   */
  wake(): Promise<VipBoxState> {
    if (!this.cfg) return Promise.resolve('off');
    const t = this.now();
    if (this.cached && t - this.cached.at < 3_000) return Promise.resolve(this.cached.state);
    this.inflight ??= this.look().then(
      (state) => {
        this.cached = { at: this.now(), state };
        return state;
      },
      (e: unknown) => {
        this.log('vip box: EC2 did not answer', { error: e instanceof Error ? e.message : String(e) });
        return 'unknown' as const;
      },
    ).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** EC2's state only, nothing started (the dev page's overview): 'stopped' / 'stopping' / 'starting' / 'running', or null. */
  async peek(): Promise<'stopped' | 'stopping' | 'starting' | 'running' | null> {
    if (!this.cfg) return null;
    try {
      const s = ec2StateOf(await this.ec2({ Action: 'DescribeInstances', 'InstanceId.1': this.cfg.instance }));
      return s === 'stopped' ? 'stopped' : s === 'stopping' || s === 'shutting-down' ? 'stopping' : s === 'pending' ? 'starting' : s === 'running' ? 'running' : null;
    } catch {
      return null;
    }
  }

  private async look(): Promise<VipBoxState> {
    const xml = await this.ec2({ Action: 'DescribeInstances', 'InstanceId.1': this.cfg!.instance });
    const ec2 = ec2StateOf(xml);
    if (ec2 === 'running') return (await this.executorUp()) ? 'ready' : 'starting';
    if (ec2 === 'pending') return 'starting';
    if (ec2 === 'stopped') {
      if (this.now() - this.lastStart < 20_000) return 'starting';
      this.lastStart = this.now();
      const s = ec2StateOf(await this.ec2({ Action: 'StartInstances', 'InstanceId.1': this.cfg!.instance }));
      this.log('vip box: started', { instance: this.cfg!.instance, state: s });
      return 'starting';
    }
    if (ec2 === 'stopping' || ec2 === 'shutting-down') return 'stopping';
    return 'unknown';
  }
}

let shared: VipBox | null = null;
export function vipBox(log?: (msg: string, o?: Record<string, unknown>) => void): VipBox {
  shared ??= new VipBox(vipBoxConfigFrom(), fetch as unknown as Fetch, Date.now, log);
  return shared;
}
