import type { ErrorRequestHandler } from "express";
import type { Logger } from "@crm/logger";
import { HttpError } from "../lib/http-error.js";

interface RequestError extends Error {
  type?: string;
  status?: number;
}

/** Central error handler. Client responses never include stacks or internals. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof HttpError) {
      if (error.statusCode >= 500) {
        logger.error({ err: { name: error.name, message: error.message } }, "Request failed");
      }
      res.status(error.statusCode).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
      return;
    }

    const requestError = error as RequestError;

    // body-parser errors: send a safe message and never echo the raw body.
    if (requestError.type === "entity.parse.failed") {
      res.status(400).json({
        error: { code: "INVALID_JSON", message: "Request body must be valid JSON" },
      });
      return;
    }
    if (requestError.type === "entity.too.large") {
      res.status(413).json({
        error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" },
      });
      return;
    }

    logger.error(
      {
        err: {
          name: requestError.name,
          message: requestError.message,
          stack: requestError.stack,
        },
      },
      "Unhandled request error",
    );
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
    });
  };
}
