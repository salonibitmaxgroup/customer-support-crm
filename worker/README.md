# worker

Background job processing using BullMQ and Redis.

This worker contains the Redis/BullMQ foundation and queue definitions. The API
does not produce BullMQ jobs yet, so keep this optional until queue processors
are enabled. Start it separately with `pnpm dev:worker`.
