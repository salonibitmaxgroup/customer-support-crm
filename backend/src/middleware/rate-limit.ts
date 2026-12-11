import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";

/**
 * Rate-limit settings. Defaults are intentionally generous for shared office
 * networks; every value can be overridden through environment configuration.
 */
export interface RateLimitSettings {
  enabled: boolean;
  login: { windowMs: number; max: number };
  refresh: { windowMs: number; max: number };
  email: { windowMs: number; max: number };
  public: { windowMs: number; max: number };
  passwordReset: { windowMs: number; max: number };
}

export const DEFAULT_RATE_LIMIT_SETTINGS: RateLimitSettings = {
  enabled: true,
  login: { windowMs: 15 * 60 * 1000, max: 20 },
  refresh: { windowMs: 15 * 60 * 1000, max: 120 },
  email: { windowMs: 60 * 60 * 1000, max: 10 },
  public: { windowMs: 15 * 60 * 1000, max: 60 },
  passwordReset: { windowMs: 15 * 60 * 1000, max: 5 },
};

export interface RateLimiters {
  login: RequestHandler;
  refresh: RequestHandler;
  email: RequestHandler;
  public: RequestHandler;
  passwordReset: RequestHandler;
}

const passthrough: RequestHandler = (_req, _res, next) => next();

/**
 * Build the API limiters. Only sensitive routes are wrapped; normal
 * authenticated CRM traffic and Socket.IO are never rate limited here.
 */
export function createRateLimiters(
  settings: RateLimitSettings = DEFAULT_RATE_LIMIT_SETTINGS,
): RateLimiters {
  if (!settings.enabled) {
    return {
      login: passthrough,
      refresh: passthrough,
      email: passthrough,
      public: passthrough,
      passwordReset: passthrough,
    };
  }

  const make = (
    options: { windowMs: number; max: number },
    extra: { skipSuccessfulRequests?: boolean } = {},
  ): RequestHandler =>
    rateLimit({
      windowMs: options.windowMs,
      limit: options.max,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      skipSuccessfulRequests: extra.skipSuccessfulRequests ?? false,
      handler: (req, res, _next, handlerOptions) => {
        const rateLimitInfo = (req as typeof req & { rateLimit?: { resetTime?: Date } }).rateLimit;
        const resetTime = rateLimitInfo?.resetTime;
        const retryAfter = resetTime
          ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
          : Math.ceil(options.windowMs / 1000);
        res.setHeader("Retry-After", String(retryAfter));
        res.status(handlerOptions.statusCode).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please try again later.",
          },
        });
      },
    });

  return {
    // Successful logins do not count, so a busy office does not lock itself out.
    login: make(settings.login, { skipSuccessfulRequests: true }),
    refresh: make(settings.refresh),
    email: make(settings.email),
    public: make(settings.public),
    passwordReset: make(settings.passwordReset),
  };
}


