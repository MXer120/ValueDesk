# The VIP box on demand

Owner 2026-12-04: "make the vip box only start when someone is using it".

The VIP executor's machine (AWS Tokyo `vs-bot-test`, i-0398e4c2976e34b1c, t4g.small, EIP 54.64.113.41,
`ssh -i ~/.ssh/valuescan-contabo ec2-user@54.64.113.41`) powers itself off when nobody uses it and is started again
by server 1's API when someone does.

| Part | Where | What |
|---|---|---|
| `vip-idle.sh` + `vip-idle.timer` | box, `/usr/local/bin`, `/etc/systemd/system` | every minute: powers off when nothing runs (rules in the script's header) |
| `Caddyfile` | box, `/etc/caddy/Caddyfile` | the access log `vip-idle.sh` reads: gated user requests only, no headers, no IPs |
| `ops/vipBox.ts`, `GET /api/vs/vip/wake` | server 1 API | EC2 StartInstances (one per 20 s), says `ready` / `starting` / `stopping` / `off` / `unknown` |
| `copy/vipWake.ts` | web | a VIP request that finds the box down (502, or no connection for a read) waits for it and is sent once more; a move to VIP wakes it first |

## Switches

- Power-off on: `sudo touch /etc/valuedesk/vip-idle.on` on the box. Without the file the timer only logs
  `idle (would power off ...)` (`journalctl -t vip-idle`).
- Hold it up (maintenance, a live test on the 8799 test executor): `sudo touch /run/vip-keep-awake` (gone at the next
  boot). An ssh session holds it up too.
- The instance's shutdown behaviour must be **stop** (set 2026-12-04; it was `terminate`, so a power-off would have
  deleted the box): `aws ec2 describe-instance-attribute --instance-id i-0398e4c2976e34b1c --attribute instanceInitiatedShutdownBehavior`.

## Server 1 env (`/etc/valuescan/api.local.env`)

```
VALUESCAN_VIP_INSTANCE=i-0398e4c2976e34b1c
VALUESCAN_VIP_REGION=ap-northeast-1
VALUESCAN_VIP_AWS_KEY_ID=...
VALUESCAN_VIP_AWS_SECRET=...
```

`VALUESCAN_ADMIN_VIP_URL` (already set) is where it checks that the executor answers. Unset key: the route answers
`off` and the web does not wait (the box must then stay on: remove `vip-idle.on`).

The key belongs to an IAM user that may do nothing else:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "ec2:StartInstances", "Resource": "arn:aws:ec2:ap-northeast-1:568311961884:instance/i-0398e4c2976e34b1c" },
    { "Effect": "Allow", "Action": "ec2:DescribeInstances", "Resource": "*" }
  ]
}
```

## Measured 2026-12-04

- Power-off on the box to EC2 `stopped`: 17 s.
- While stopped, www's `/api/copy-vip/v1/info` answers 502 after 22.8 s (server 1 Caddy's `lb_try_duration 20s`).
- StartInstances to `/api/copy-vip/v1/info` 200 through www: 25.2 s (all four units up, feed ring back in /run).
- So the first VIP request after a sleep takes about 50 s; the page shows "Starting the VIP servers".
