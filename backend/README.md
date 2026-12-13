# backend

Express backend for the Customer Support CRM.

Responsibilities:
- REST API endpoints
- Authentication endpoints
- Socket.IO real-time server

## Environment

Copy `.env.example` to `.env` in this directory. The API loads `backend/.env`;
existing shell variables take precedence. MongoDB and Redis must be available
locally or configured with `MONGODB_URI` and `REDIS_HOST`/`REDIS_PORT` (or
`REDIS_URL`).

## Super Admin bootstrap

The first platform Super Admin is created from environment variables. There is no public Super Admin registration endpoint.

1. Set these variables in the repository environment file:
   - `SUPER_ADMIN_BOOTSTRAP_EMAIL` (required)
   - `SUPER_ADMIN_BOOTSTRAP_PASSWORD` (required, at least 8 characters)
   - `SUPER_ADMIN_BOOTSTRAP_NAME` (optional, defaults to `Super Admin`)
2. Run:

   ```sh
   pnpm --filter @crm/api bootstrap:super-admin
   ```

3. Sign in at `/login` with that email and password. Leave the company slug empty - Super Admin accounts are platform-level and have no tenant.

The command prints only the account email. It never prints the password or the password hash. It does nothing when a Super Admin already exists, so it cannot create duplicates. To use a different environment file, pass its path as the first argument.

Only the bootstrap command creates Super Admin accounts. No API endpoint creates or promotes a user to `SUPER_ADMIN`.
