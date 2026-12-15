# Live Chat attachments

Attachment support is implemented end to end on the backend and is rendered
inside chat transcripts. The upload control in the composer is not wired yet,
so this document describes the storage contract that the UI and deployments
must follow.

## Data model

- `LiveChatAttachment` stores only metadata: tenant, conversation, uploader,
  original name, detected MIME type, byte size, and a server-generated storage
  key. It never stores file bytes.
- `LiveChatMessage.attachments` keeps a small snapshot (attachment id, name,
  MIME type, size) so a transcript renders without extra lookups.
- Messages also carry `deliveredAt`, `readAt`, and `reactions`. Older messages
  without those fields remain readable because every field has a safe default.

## Storage provider

`backend/src/storage/livechat-storage.ts` defines the provider abstraction.

- **Development:** `LocalLiveChatStorage` writes under `LIVE_CHAT_UPLOAD_DIR`.
  Keys are `tenantId/conversationId/<uuid>.<ext>` and are resolved with a
  strict pattern plus a root-directory check, so a key can never escape the
  upload root.
- **Production:** storage is deliberately disabled until a secure object
  storage provider is configured. Uploads return
  `503 STORAGE_UNAVAILABLE`; the API never silently writes uploads to a
  production filesystem.

## Environment variables

| Name | Purpose | Default |
| --- | --- | --- |
| `LIVE_CHAT_UPLOAD_DIR` | Local development upload root | unset (storage disabled) |
| `LIVE_CHAT_MAX_ATTACHMENT_BYTES` | Maximum accepted attachment size | `5242880` (5 MB) |

Do not put credentials or a production storage path in a committed file. The
existing environment file is never read or changed by the attachment code.

## Allowed content

JPEG, PNG, WebP, PDF, TXT and DOCX. Type detection uses magic bytes (and the
ZIP manifest for DOCX, UTF-8 validation for TXT), never the extension or the
client-provided Content-Type alone.

## HTTP endpoints

- `POST /api/livechat/attachments?conversationId=<id>&name=<file name>`
  with the raw file bytes as the request body. Requires an authenticated
  session and membership in the conversation.
- `GET /api/livechat/attachments/:id` streams the file. Every request is
  re-authorized against the owning conversation and tenant. Images and PDFs
  are served inline; other files are served as a download.

Both endpoints use the existing session authentication. The browser UI needs a
public API base URL or a same-origin Next.js proxy before it can call them,
which is why the composer upload control is still pending.

## Operations

- Back up the database before deploying schema changes.
- Create the attachment collection indexes through the normal Mongoose index
  build, or run them explicitly in deployment.
- Configure a production storage provider before enabling uploads. Until
  then, Live Chat works without attachments.
