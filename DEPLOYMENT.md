# Deployment Guide

This guide describes a production deployment of the Customer Support CRM
monorepo. It does not assume a hosting provider and does not require Docker.

## 1. Required software

- Node.js 22 or newer
- pnpm 12.10.1 (`corepack enable` then `corepack prepare pnpm@12.10.1 --activate`)
- MongoDB 7 or newer
- Redis 7 or newer only when the background worker is deployed
- A reverse proxy or managed platform that terminates TLS

## 2. Install and build

```cmd
pnpm install --frozen-lockfile
pnpm build
```

The frontend build is `pnpm --filter @crm/web build`. The backend build is
`pnpm --filter @crm/api build`. The worker build is
`pnpm --filter @crm/worker build`.

## 3. Environment configuration

Keep real environment files out of source control. The API and worker read
the backend environment file. The frontend reads its own environment file and
the process environment.

Frontend variables (no secrets):

- `API_URL` - server-side API base URL, for example `https://api.example.com`
- `NEXT_PUBLIC_APP_URL` - public frontend URL
- `NEXT_PUBLIC_SOCKET_URL` - public Socket.IO origin, usually the API URL

Never put JWT secrets, database credentials, SMTP passwords, OAuth secrets, or
encryption keys in a `NEXT_PUBLIC_*` variable.

Backend variables:

- Runtime: `NODE_ENV`, `API_PORT`, `API_URL`, `WEB_URL`, `CORS_ORIGIN`
- Database: `MONGODB_URI`
- Authentication: `JWT_SECRET` (32+ characters), `JWT_EXPIRES_IN`,
  `REFRESH_TOKEN_EXPIRES_IN`
- Super Admin bootstrap (optional): `SUPER_ADMIN_BOOTSTRAP_EMAIL`,
  `SUPER_ADMIN_BOOTSTRAP_PASSWORD`, `SUPER_ADMIN_BOOTSTRAP_NAME`
- Email: `EMAIL_PROVIDER`, `EMAIL_ENCRYPTION_KEY` (16+ characters),
  `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_USER`,
  `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`,
  `SMTP_CONNECTION_TIMEOUT`, `SMTP_GREETING_TIMEOUT`, `SMTP_SOCKET_TIMEOUT`
- Google OAuth (optional): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `GOOGLE_REDIRECT_URI`, `GOOGLE_OAUTH_STATE_SECRET` (32+ characters)
- Worker/Redis (only when the worker is deployed): `REDIS_HOST`, `REDIS_PORT`,
  or `REDIS_URL`

SMTP names are compatible with both common conventions. `SMTP_PASSWORD` and
`SMTP_FROM_EMAIL` are canonical; `SMTP_PASS` and `EMAIL_FROM` are accepted as
fallbacks. When both names are set, the canonical value wins. `EMAIL_PROVIDER=smtp`
continues to select SMTP.

The API validates configuration at startup and stops with an error naming the
invalid variables. It never prints their values.

## 4. MongoDB

Provision a MongoDB database and set `MONGODB_URI`. Mongoose creates the
application indexes declared on each model at connection time. Use a
least-privilege database user. Do not point a production deployment at a
development database.

## 5. Redis and the worker

The API does not require Redis, but it uses Redis for durable email delivery
when Redis is available. Set `REDIS_URL` or `REDIS_HOST`/`REDIS_PORT`. The API
runs a BullMQ worker on the existing `email-processing` queue. If Redis is
unavailable, it logs a warning and falls back to in-process email delivery, so
the message is not silently discarded but is not durable.

The standalone worker remains optional infrastructure:

```cmd
pnpm --filter @crm/worker start
```

It checks Redis with a bounded ping and exits with code 1 when Redis is
unavailable. It handles `SIGINT` and `SIGTERM` with a 10 second shutdown timeout.

## 6. Start the services

Run the API and frontend as separate processes:

```cmd
pnpm --filter @crm/api start
pnpm --filter @crm/web start
```

Optional worker:

```cmd
pnpm --filter @crm/worker start
```

The default API port is 4000 and the default frontend port is 3000. Set
`API_PORT` when the API must listen on another port.

## 7. Health check

`GET /api/health` returns the API health response. Use it for platform health
checks and for readiness probes after MongoDB connects.

## 8. Email and Gmail setup

- SMTP: server SMTP comes from the `SMTP_*` variables. If the server has no
  SMTP, a tenant admin can save a company SMTP mailbox in Settings > Email.
  Set `EMAIL_ENCRYPTION_KEY` so stored passwords can be encrypted.
- Gmail SMTP: use `smtp.gmail.com`, port 587, STARTTLS, and a Google App
  Password. A normal Gmail account password does not work.
- Gmail API: create a Google OAuth client, set the Google variables, register
  `GOOGLE_REDIRECT_URI`, and use Connect Gmail in Settings > Email. The app
  requests `gmail.send` and `userinfo.email`.
- Stored SMTP passwords and OAuth refresh tokens are encrypted with the
  existing encryption service. They are never returned by the API.
- Incoming email is not implemented in the current project. Receiving needs an
  external inbound provider (or IMAP/Gmail read access), a mailbox-to-tenant
  mapping, message-id threading storage, and attachment storage. The current
  Gmail scope is send-only, so Gmail receiving is not enabled.

## 8b. SMTP relay on Vercel (for Render Free)

Render Free web services block outbound SMTP on ports 25, 465 and 587. Keep the
existing email flow, but forward it over HTTPS to the protected Vercel Function
at `frontend/src/app/api/email/relay/route.ts`.

Vercel project (root directory `frontend/`), private environment variables:

- `SMTP_HOST` - `mail.btclienterminal.com`
- `SMTP_PORT` - `465`
- `SMTP_SECURE` - `true` (implicit TLS)
- `SMTP_USER` - SMTP login
- `SMTP_PASSWORD` - SMTP password (or `SMTP_PASS`)
- `SMTP_FROM_EMAIL` - sender address (or `EMAIL_FROM`)
- `SMTP_FROM_NAME` - optional display name
- `SMTP_RELAY_SECRET` - 32+ random characters, shared with Render
- `SMTP_RELAY_TIMEOUT_MS` - optional, default `25000`

Never prefix these with `NEXT_PUBLIC_`: they must stay server-side.

Render service, environment variables:

- `SMTP_RELAY_URL` - `https://<your-vercel-app>/api/email/relay`
- `SMTP_RELAY_SECRET` - the same value as Vercel
- `SMTP_RELAY_TIMEOUT_MS` - optional

When `SMTP_RELAY_URL` is set, the API uses the relay and does not open a direct
SMTP connection. When it is absent, the existing direct-SMTP behavior is kept.
The relay requires `Authorization: Bearer <SMTP_RELAY_SECRET>`, accepts only
validated fields and always uses the server-configured sender. It never returns
credentials.

Deploy order:

1. Deploy the Vercel frontend with the relay variables and secret.
2. Set `SMTP_RELAY_URL` and `SMTP_RELAY_SECRET` on Render.
3. Redeploy or restart the Render service.
4. Sign in as a tenant admin and use Settings > Email > Test connection.
5. Send one real ticket notification and confirm the Render log has no SMTP
   connection error.

Removing the relay: delete `SMTP_RELAY_URL` from Render, then redeploy. Direct
SMTP remains available on a paid Render instance.
## 9. Reverse proxy and TLS

Terminate TLS at the proxy. Forward `/api` and Socket.IO traffic to the API
process and all other traffic to the Next.js process. Keep the original host
and protocol headers. Set `CORS_ORIGIN` and `WEB_URL` to the public frontend
origin. Cookies are `HttpOnly`; use HTTPS in production.

## 10. Troubleshooting

- API exits at startup: read the variable names in the error and fix the
  backend environment file. Check that `JWT_SECRET` is not the example
  placeholder.
- API cannot connect: verify `MONGODB_URI`, network access, and database user
  permissions.
- Worker exits with code 1: verify Redis is reachable and the Redis variables
  are correct.
- Emails are skipped: the tenant email configuration is missing or the SMTP
  credentials are invalid. Use the mailbox connection test.
- Email jobs are not durable: verify Redis is reachable. The API falls back to
  in-process delivery when Redis is unavailable.
- Gmail callback fails: confirm `GOOGLE_REDIRECT_URI` exactly matches the URL
  registered in the Google console and that `GOOGLE_OAUTH_STATE_SECRET` is set.
- Frontend cannot reach the API: check `API_URL`, `NEXT_PUBLIC_SOCKET_URL`,
  and the proxy routing.

## 7. Health, readiness and rate limits

- `GET /api/health` - liveness only. Returns 200 while the API process can answer requests.
- `GET /api/ready` - readiness. Pings MongoDB and returns 200 only when it answers, otherwise 503 with `{"status":"not_ready","checks":{"database":"down"}}`. In production it also requires the Redis PING and a ready, running, unpaused email worker; otherwise it returns 503 with `emailQueue: "down"`. Neither endpoint returns connection strings, credentials or stack traces.

Sensitive routes are rate limited with `express-rate-limit`:

| Route | Default window | Default maximum |
|---|---:|---:|
| `POST /api/auth/login` | 15 minutes | 20 failed requests per IP |
| `POST /api/auth/refresh` | 15 minutes | 120 requests per IP |
| `POST /api/email/test-connection`, `POST /api/email/test` | 1 hour | 10 requests per IP |
| `POST /api/admin/mailboxes/test` | 1 hour | 10 requests per IP |
| `GET /api/email/google/callback` | 15 minutes | 60 requests per IP |
| `POST /api/admin/users/:id/password` | 15 minutes | 5 requests per IP |

Successful logins do not count toward the login limit. A blocked request returns HTTP 429 with `{"error":{"code":"RATE_LIMITED","message":"Too many requests. Please try again later."}}` and a `Retry-After` header. Configure the limits with the `*_RATE_LIMIT_WINDOW_MS` and `*_RATE_LIMIT_MAX` variables listed in the backend environment example. Set `RATE_LIMIT_ENABLED=false` only when a trusted upstream gateway enforces equivalent limits.

When the API is behind a reverse proxy, set `TRUST_PROXY` to the exact hop count (for example `1`) or the proxy IP/CIDR ranges. Leave it empty otherwise. Never set it to `true`: that would trust any client-supplied `X-Forwarded-For` header.

## 8. Worker deployment status

Email jobs are processed by the BullMQ worker that the API starts when Redis is available. The standalone `@crm/worker` package is still infrastructure only: it registers the `ticket-assignment`, `email-processing` and `notifications` queues and handles shutdown, but has no job processors of its own. Do not deploy it as a production job processor until real processors exist. The API does not require Redis, but without it email delivery is not durable.

## 9. Production security configuration

- Terminate TLS at the reverse proxy and forward only to the API.
- Set a strong `JWT_SECRET` (32+ random characters) and a separate `GOOGLE_OAUTH_STATE_SECRET` if Google OAuth is enabled.
- Set `CORS_ORIGIN` to the exact frontend origin when browser cross-origin access is needed. The API has no wildcard CORS policy.
- Set `TRUST_PROXY` correctly when behind a proxy.
- Keep `MONGODB_URI`, SMTP credentials, OAuth secrets and encryption keys out of frontend variables and source control.
- Rate limiting is in-process. A multi-instance deployment should use a shared store or an upstream gateway for consistent limits.
- CSP is not set by the API (it returns JSON only). Apply CSP at the frontend/hosting layer.
