import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Attachment storage abstraction.
 *
 * Local disk is for development only. Production stays disabled until a
 * secure object-storage provider is configured; the API never silently writes
 * uploads to a production filesystem.
 */

export class AttachmentStorageUnavailableError extends Error {
  constructor() {
    super("Attachment storage is not configured");
    this.name = "AttachmentStorageUnavailableError";
  }
}

export interface PutAttachmentInput {
  tenantId: string;
  conversationId: string;
  extension: string;
  data: Buffer;
}

export interface LiveChatAttachmentStorage {
  readonly kind: "local" | "disabled";
  put(input: PutAttachmentInput): Promise<{ key: string }>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/** Keys are server-generated: tenant/conversation/uuid.ext */
const STORAGE_KEY_PATTERN =
  /^[a-f0-9]{24}\/[a-f0-9]{24}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/;

export class LocalLiveChatStorage implements LiveChatAttachmentStorage {
  readonly kind = "local" as const;

  constructor(private readonly rootDir: string) {}

  /** Resolve a key and refuse anything outside the upload root. */
  private resolveKey(key: string): string {
    if (!STORAGE_KEY_PATTERN.test(key)) {
      throw new Error("Invalid attachment storage key");
    }
    const root = path.resolve(this.rootDir);
    const resolved = path.resolve(root, key);
    if (!resolved.startsWith(root + path.sep)) {
      throw new Error("Invalid attachment storage key");
    }
    return resolved;
  }

  async put(input: PutAttachmentInput): Promise<{ key: string }> {
    const key = `${input.tenantId}/${input.conversationId}/${randomUUID()}.${input.extension}`;
    const file = this.resolveKey(key);
    await mkdir(path.dirname(file), { recursive: true });
    // wx: never overwrite an existing object.
    await writeFile(file, input.data, { flag: "wx" });
    return { key };
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async delete(key: string): Promise<void> {
    await unlink(this.resolveKey(key));
  }
}

export class DisabledLiveChatStorage implements LiveChatAttachmentStorage {
  readonly kind = "disabled" as const;

  async put(): Promise<{ key: string }> {
    throw new AttachmentStorageUnavailableError();
  }

  async get(): Promise<Buffer> {
    throw new AttachmentStorageUnavailableError();
  }

  async delete(): Promise<void> {
    // Nothing was stored.
  }
}

export function createLiveChatStorage(
  env: NodeJS.ProcessEnv = process.env,
): LiveChatAttachmentStorage {
  // Production uploads stay off until a secure provider is configured.
  if (env.NODE_ENV === "production") return new DisabledLiveChatStorage();
  const rootDir = env.LIVE_CHAT_UPLOAD_DIR;
  if (!rootDir) return new DisabledLiveChatStorage();
  return new LocalLiveChatStorage(rootDir);
}
