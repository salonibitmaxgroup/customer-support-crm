/**
 * Small, dependency-free token buckets for live-chat socket events.
 *
 * Limits are enforced per authenticated user (tenant + user id) and per
 * socket. A second browser tab shares the user bucket but has its own socket
 * bucket. Ticket events never pass through this limiter.
 */

export interface BucketConfig {
  /** Maximum tokens the bucket can hold. */
  capacity: number;
  /** Tokens added per second. */
  refillPerSecond: number;
}

export type LiveChatLimitedEvent =
  | "livechat:request"
  | "livechat:accept"
  | "livechat:message"
  | "livechat:end"
  | "livechat:open"
  | "livechat:sync"
  | "livechat:delivered"
  | "livechat:read"
  | "livechat:typing"
  | "livechat:reaction"
  | "livechat:search";

export interface LiveChatRateLimitConfig {
  perSocket: BucketConfig;
  perUser: BucketConfig;
  /** Optional token cost per event. Defaults to one token. */
  costs?: Partial<Record<LiveChatLimitedEvent, number>>;
}

/**
 * Deliberately generous defaults: they stop a runaway client without getting
 * in the way of a normal conversation. Deployments can pass their own values.
 */
export const DEFAULT_LIVE_CHAT_RATE_LIMITS: LiveChatRateLimitConfig = {
  perSocket: { capacity: 20, refillPerSecond: 4 },
  perUser: { capacity: 60, refillPerSecond: 12 },
  costs: {
    "livechat:request": 2,
    "livechat:accept": 2,
    "livechat:sync": 2,
  },
};

export type TokenBucketResult =
  | { ok: true }
  | { ok: false; retryAfterMs: number };

export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    private readonly config: BucketConfig,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = config.capacity;
    this.updatedAt = now();
  }

  private refill(): void {
    const now = this.now();
    const elapsedSeconds = Math.max(0, now - this.updatedAt) / 1000;
    this.tokens = Math.min(
      this.config.capacity,
      this.tokens + elapsedSeconds * this.config.refillPerSecond,
    );
    this.updatedAt = now;
  }

  /** Check without consuming, so a rejected pair of buckets costs nothing. */
  peek(cost = 1): TokenBucketResult {
    this.refill();
    if (this.tokens >= cost) return { ok: true };

    const missing = cost - this.tokens;
    const retryAfterMs =
      this.config.refillPerSecond <= 0
        ? Number.MAX_SAFE_INTEGER
        : Math.ceil((missing / this.config.refillPerSecond) * 1000);
    return { ok: false, retryAfterMs };
  }

  consume(cost = 1): void {
    this.tokens -= cost;
  }

  take(cost = 1): TokenBucketResult {
    const result = this.peek(cost);
    if (result.ok) this.consume(cost);
    return result;
  }
}

export type RateLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterMs: number };

export interface LiveChatLimiterLifecycle {
  /** Upper bound on retained per-user buckets. Defaults to 10 000. */
  maxUserBuckets?: number;
  /** Idle time after which a bucket may be pruned. Defaults to 10 minutes. */
  userBucketTtlMs?: number;
}

interface UserBucketEntry {
  bucket: TokenBucket;
  lastSeen: number;
}

/**
 * Owns the per-user and per-socket buckets. It also tracks how many sockets a
 * user has in this process, which the live-chat handlers use as presence.
 *
 * Per-user buckets outlive a disconnect on purpose: reconnecting must not
 * reset a rate limit. They are pruned by age only when the map grows past its
 * bound, so memory stays bounded without a background timer.
 */
export class LiveChatRateLimiter {
  private readonly userBuckets = new Map<string, UserBucketEntry>();
  private readonly socketBuckets = new Map<string, TokenBucket>();
  private readonly userSockets = new Map<string, Set<string>>();
  private readonly maxUserBuckets: number;
  private readonly userBucketTtlMs: number;

  constructor(
    private readonly config: LiveChatRateLimitConfig = DEFAULT_LIVE_CHAT_RATE_LIMITS,
    private readonly now: () => number = Date.now,
    lifecycle: LiveChatLimiterLifecycle = {},
  ) {
    this.maxUserBuckets = lifecycle.maxUserBuckets ?? 10_000;
    this.userBucketTtlMs = lifecycle.userBucketTtlMs ?? 10 * 60_000;
  }

  /** Number of retained user buckets. Exposed for diagnostics and tests. */
  get userBucketCount(): number {
    return this.userBuckets.size;
  }

  private userEntry(userKey: string): UserBucketEntry {
    const existing = this.userBuckets.get(userKey);
    if (existing) {
      existing.lastSeen = this.now();
      return existing;
    }
    const entry: UserBucketEntry = {
      bucket: new TokenBucket(this.config.perUser, this.now),
      lastSeen: this.now(),
    };
    this.userBuckets.set(userKey, entry);
    this.pruneUserBuckets();
    return entry;
  }

  /** Keep memory bounded: drop expired buckets, then the oldest surplus. */
  private pruneUserBuckets(): void {
    if (this.userBuckets.size <= this.maxUserBuckets) return;

    const now = this.now();
    for (const [key, entry] of this.userBuckets) {
      if (now - entry.lastSeen > this.userBucketTtlMs) this.userBuckets.delete(key);
    }
    if (this.userBuckets.size <= this.maxUserBuckets) return;

    const oldestFirst = [...this.userBuckets.entries()].sort(
      (left, right) => left[1].lastSeen - right[1].lastSeen,
    );
    const surplus = this.userBuckets.size - this.maxUserBuckets;
    for (let index = 0; index < surplus; index += 1) {
      const key = oldestFirst[index]?.[0];
      if (key !== undefined) this.userBuckets.delete(key);
    }
  }

  /** Register a socket for a user. Returns the user's socket count. */
  connect(userKey: string, socketId: string): number {
    const sockets = this.userSockets.get(userKey) ?? new Set<string>();
    sockets.add(socketId);
    this.userSockets.set(userKey, sockets);
    this.userEntry(userKey);
    return sockets.size;
  }

  /** Number of sockets this user has in this process. */
  socketCount(userKey: string): number {
    return this.userSockets.get(userKey)?.size ?? 0;
  }

  /** Remove a socket. Returns how many sockets the user still has. */
  disconnect(userKey: string, socketId: string): number {
    this.socketBuckets.delete(socketId);
    const sockets = this.userSockets.get(userKey);
    if (!sockets) return 0;
    sockets.delete(socketId);
    if (sockets.size === 0) {
      this.userSockets.delete(userKey);
      // The user bucket is intentionally kept so a reconnect cannot reset it.
      return 0;
    }
    return sockets.size;
  }

  check(userKey: string, socketId: string, event: LiveChatLimitedEvent): RateLimitDecision {
    const cost = this.config.costs?.[event] ?? 1;

    const socketBucket =
      this.socketBuckets.get(socketId) ??
      new TokenBucket(this.config.perSocket, this.now);
    this.socketBuckets.set(socketId, socketBucket);

    // Peek both before consuming either: a user-level rejection must not
    // spend a socket token.
    const socketResult = socketBucket.peek(cost);
    if (!socketResult.ok) {
      return { allowed: false, retryAfterMs: socketResult.retryAfterMs };
    }

    const userBucket = this.userEntry(userKey).bucket;
    const userResult = userBucket.peek(cost);
    if (!userResult.ok) {
      return { allowed: false, retryAfterMs: userResult.retryAfterMs };
    }

    socketBucket.consume(cost);
    userBucket.consume(cost);
    return { allowed: true };
  }
}
