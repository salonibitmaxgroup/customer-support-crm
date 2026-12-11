# Customer Support CRM

Customer Support CRM is a pnpm monorepo containing a Next.js frontend,
an Express API, shared workspace packages, and an optional BullMQ/Redis worker.

## Windows development setup

Install Node.js and pnpm, then install and start MongoDB and Redis using Windows
services or native Windows builds.

MongoDB default connection:

```cmd
MONGODB_URI=mongodb://localhost:27017/customer_crm
```

Redis default connection:

```cmd
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
```

You may instead set `REDIS_URL=redis://localhost:6379` in `backend/.env`.

Create environment files without copying secrets into source control:

```cmd
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env
```

Edit `backend\.env` for database, authentication, and email settings. Do not put
passwords or signing keys in `frontend\.env`. Shell variables override `.env`
values.

Install and start everything:

```cmd
pnpm install
pnpm dev
```

This starts the API on `http://localhost:4000` and the Next.js frontend on
`http://localhost:3000`. Press Ctrl+C once to stop both processes.

## Individual commands

```cmd
pnpm dev:frontend
pnpm dev:backend
pnpm dev:worker
pnpm build
pnpm test
pnpm typecheck
```

The worker is separate and optional. It is not started by `pnpm dev` because its
queue foundation is not currently producing or processing application jobs.

## Super Admin bootstrap

Set `SUPER_ADMIN_BOOTSTRAP_*` values in `backend\.env`, then run:

```cmd
pnpm --filter @crm/api bootstrap:super-admin
```


## Production deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for production configuration, build, service startup, health checks, email setup and troubleshooting.
