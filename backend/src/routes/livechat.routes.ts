import { Router, raw } from "express";
import { authenticate } from "../middleware/authenticate.js";
import { requireTenantContext } from "../lib/tenant-context.js";
import { HttpError } from "../lib/http-error.js";
import { maxAttachmentBytes } from "../lib/livechat-attachment.js";
import {
  downloadLiveChatAttachment,
  uploadLiveChatAttachment,
} from "../services/livechat-attachment.service.js";
import { createLiveChatStorage } from "../storage/livechat-storage.js";

export interface LiveChatRouterOptions {
  jwtSecret: string;
}

const toHttpError = (error?: string): HttpError => {
  switch (error) {
    case "invalid_payload":
      return new HttpError(400, "INVALID_PAYLOAD", "Invalid attachment request");
    case "forbidden":
      return new HttpError(403, "FORBIDDEN", "You cannot access this conversation");
    case "not_found":
      return new HttpError(404, "NOT_FOUND", "Attachment not found");
    case "file_too_large":
      return new HttpError(413, "FILE_TOO_LARGE", "Attachment is too large");
    case "unsupported_file_type":
      return new HttpError(415, "UNSUPPORTED_FILE_TYPE", "Unsupported attachment type");
    case "storage_unavailable":
      return new HttpError(
        503,
        "STORAGE_UNAVAILABLE",
        "Attachment storage is not configured for this deployment",
      );
    default:
      return new HttpError(400, "ATTACHMENT_ERROR", "Attachment request failed");
  }
};

/**
 * Authorized Live Chat attachment endpoints.
 *
 * Binary bodies use express.raw so no multipart dependency is added. The
 * filename and conversation id are metadata only; content is validated from
 * its bytes and every download is re-authorized against the conversation.
 */
export function createLiveChatRouter({ jwtSecret }: LiveChatRouterOptions): Router {
  const router = Router();
  const storage = createLiveChatStorage();

  router.use(authenticate(jwtSecret));

  router.post(
    "/attachments",
    raw({ type: () => true, limit: maxAttachmentBytes() }),
    async (req, res, next) => {
      try {
        const actor = requireTenantContext(req);
        const conversationId = String(req.query.conversationId ?? "");
        const name = String(req.query.name ?? "");
        const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        const outcome = await uploadLiveChatAttachment(
          actor,
          conversationId,
          { name, data },
          storage,
        );
        if (!outcome.ok || !outcome.attachment) {
          next(toHttpError(outcome.error));
          return;
        }
        res.status(201).json({ attachment: outcome.attachment });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/attachments/:id", async (req, res, next) => {
    try {
      const actor = requireTenantContext(req);
      const outcome = await downloadLiveChatAttachment(
        actor,
        req.params.id,
        storage,
      );
      if (!outcome.ok || !outcome.data) {
        next(toHttpError(outcome.error));
        return;
      }

      const safeName =
        (outcome.name ?? "attachment")
          .replace(/[^\w.\- ]+/g, "_")
          .slice(0, 120) || "attachment";
      const inline =
        outcome.mimeType?.startsWith("image/") === true || outcome.mimeType === "application/pdf";
      res.setHeader("Content-Type", outcome.mimeType ?? "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(outcome.data);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
