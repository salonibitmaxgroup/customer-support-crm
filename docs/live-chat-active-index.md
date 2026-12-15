# Live chat active-conversation index

Live chat keeps at most **one WAITING or ASSIGNED conversation per customer and
tenant**. The invariant is enforced by this MongoDB unique partial index:

```
{ tenantId: 1, customerId: 1, activeKey: 1 }
unique, partialFilterExpression: { activeKey: "ACTIVE" }
name: livechat_active_conversation_unique
```

`activeKey` is `"ACTIVE"` while a conversation is WAITING or ASSIGNED and `null`
after it ends. Without the index, two browser tabs can create two active chats.

## 1. Back up

Use an Atlas snapshot or `mongodump` with the connection string from your
environment (never paste credentials into a file in the repository):

```
mongodump --uri "$MONGODB_URI" --collection livechatconversations --out ./backup
```

## 2. Inspect (dry run, no writes)

`MONGODB_URI` must already be set in the shell.

```
pnpm --filter @crm/database migrate:livechat-active-index
```

The script prints how many active conversations exist, how many customers have
more than one, which rows would be ended, and how many ENDED rows still carry a
stale `activeKey` value. The last group is invisible to a query that only looks
at WAITING or ASSIGNED rows, but it makes the unique index build fail. It never
deletes documents.

## 3. Apply

```
pnpm --filter @crm/database migrate:livechat-active-index -- --apply
```

The script is idempotent:

1. Groups WAITING/ASSIGNED conversations by `tenantId` + `customerId`.
2. Keeps one canonical chat per group: an ASSIGNED chat first, then the newest
   `lastMessageAt` (rows without one sort last instead of failing).
3. Ends the remaining active chats **in place** (`status: ENDED`, `endedAt`,
   `activeKey: null`, `assignedAgentId: null`). History is preserved.
4. Sets `activeKey: "ACTIVE"` on each canonical chat.
5. Clears `activeKey` on ENDED rows that still had `"ACTIVE"`.
6. Creates and verifies the unique partial index.

Running it again is safe: a clean collection produces no updates.

If duplicate rows still block index creation, the script prints a clear error
and exits non-zero. Inspect the dry-run output and retry; do not delete history.

## 4. Verify

```
db.livechatconversations.getIndexes()
```

Expect `livechat_active_conversation_unique` with `unique: true` and
`partialFilterExpression: { activeKey: "ACTIVE" }`.

## 5. Deploy

Deploy the API **after** the index exists. On startup the API verifies it:

- Missing or invalid index: the API logs an actionable error and live-chat
  events return `unavailable`. The rest of the CRM keeps running.
- Valid index: live chat is enabled.

## Rollback

Restore the backed-up collection if the ended duplicates must become active
again. Do not drop the index while the API is serving live chat: the next
concurrent request could create a duplicate.
