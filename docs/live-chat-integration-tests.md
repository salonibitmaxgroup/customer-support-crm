# Live Chat real-MongoDB integration tests

`backend/test/livechat.integration.test.ts` exercises Live Customer Chat against a
real MongoDB database. It complements the mocked Mongoose socket tests; it does
not replace them.

## Target database

Only the disposable Atlas test database **`crm_livechat_test`** is allowed. The
suite never reads a connection string from a file and never prints one.

Safety guards, in order:

1. It reads `MONGODB_URI` from the process environment only.
2. It parses just the database segment of the URI and refuses to connect unless it
   is exactly `crm_livechat_test`.
3. It connects through the project's shared `connectDatabase()`.
4. It re-checks the connected database name and disconnects if it differs.
5. It runs `verifyActiveIndex()` read-only and refuses to run if the named unique
   partial index is missing.
6. It disables Mongoose `autoIndex` before connecting, so no index is created or
   changed by the test run.
7. It never runs the migration and never drops a database or collection.
8. It cleans up only the tenant, user and conversation ids created by this run
   (messages are removed by those conversation ids). Every fixture uses a random
   run id, so a crashed run leaves identifiable records rather than touching
   anything else.

## Prerequisites

- `MONGODB_URI` points at `crm_livechat_test` and the machine is allowed by the
  Atlas IP access list.
- The active-conversation unique partial index already exists in that database.
  The migration was already verified there; this suite only checks it.
- No local `mongod` is needed because the database is remote.

## Running

The variable was previously set in a CMD session but is not present in the
OpenCode shell. Do not paste the connection string into a command line, a file or
a chat message.

From the CMD session where `MONGODB_URI` is already set:

```cmd
cd C:\Users\salon\.local\share\opencode\worktree\5b5660\live-chat
pnpm --filter @crm/api test:integration
```

From PowerShell, read it without echoing it and keep it in this process only:

```powershell
$secure = Read-Host -AsSecureString "Paste the crm_livechat_test connection string"
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:MONGODB_URI = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
pnpm --filter @crm/api test:integration
```

`Read-Host -AsSecureString` hides the input, and the value never appears on the
command line. Remove it afterwards with `Remove-Item Env:MONGODB_URI` if desired.

Without `MONGODB_URI`, every test is skipped and the command exits successfully.
A URI that is present but points at another database fails the guard test without
connecting.

## Covered behavior

- Create and resume one active conversation.
- Concurrent requests from two tabs produce one active conversation.
- Simultaneous accepts produce exactly one winner; the loser sees
  `already_assigned` and the winner's name.
- Customer and assigned agent exchange messages that persist in order.
- Cross-tenant open, accept and message are rejected.
- Unauthorized customer/agent actions are rejected and write no message.
- Ending clears the status and `activeKey`, blocks messages and empties the
  queue.
- Customer and agent restore the same conversation after reconnect.
- Live chat creates no Ticket or Comment documents.

Socket authentication, room membership and event fan-out stay covered by the
mocked socket suite (`test/livechat.test.ts` and `test/realtime.test.ts`).

## What this suite cannot prove

- Runtime behavior if the unique index is missing in a real deployment; the
  startup verifier handles that separately.
- Requeue timer behavior across process restarts.
- Multi-instance behavior. Presence, requeue timers and rate-limit buckets are
  per process until a Socket.IO Redis adapter and sticky sessions are deployed.
