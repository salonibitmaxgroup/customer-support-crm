# frontend

Next.js frontend for the Customer Support CRM.

## Responsibilities

- Login page and HttpOnly cookie session (no tokens in localStorage)
- Dashboard with ticket KPIs, status/priority charts and recent tickets
- Tickets: list, search, filters, pagination, detail, creation, update,
  assignment, public replies, internal notes and activity timeline
- Customers: list, create, edit, detail and deactivation
- Agents: list, create, edit, detail and deactivation
- Settings: email/SMTP configuration status, test connection, test email,
  notification preferences and Google OAuth connection
- Super Admin: platform dashboard, companies (create, detail, suspend,
  reactivate), administrators, users and audit logs
- Realtime: Socket.IO connection status and live updates

Access is role-based: customers see their own tickets, agents see assigned
tickets, admins manage the workspace and Super Admins use the platform panel.

## Scripts

- `pnpm --filter @crm/web dev` - start the dev server on port 3000
- `pnpm --filter @crm/web typecheck` - TypeScript check
- `pnpm --filter @crm/web build` - production build

The Express API must run on `http://localhost:4000` (override with `API_URL`).
Realtime uses `NEXT_PUBLIC_SOCKET_URL` (default `http://localhost:4000`).
