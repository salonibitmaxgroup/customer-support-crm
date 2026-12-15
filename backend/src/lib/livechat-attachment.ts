import path from "node:path";

/**
 * Attachment type detection from file content, never from the extension or
 * the client-provided Content-Type alone.
 */

export const DEFAULT_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const maxAttachmentBytes = (): number => {
  const configured = Number(process.env.LIVE_CHAT_MAX_ATTACHMENT_BYTES);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_MAX_ATTACHMENT_BYTES;
};

export interface DetectedAttachment {
  mimeType: string;
  extension: string;
}

const startsWith = (data: Buffer, bytes: number[]): boolean =>
  data.length >= bytes.length && bytes.every((byte, index) => data[index] === byte);

const ascii = (data: Buffer, start: number, end: number): string =>
  data.subarray(start, end).toString("ascii");

const isUtf8Text = (data: Buffer): boolean => {
  if (data.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
};

/**
 * Return the safe type when the bytes match an allowed format, otherwise null.
 * DOCX and TXT need the original name because their magic bytes are generic.
 */
export function detectAttachment(
  data: Buffer,
  originalName: string,
): DetectedAttachment | null {
  if (data.length === 0) return null;
  const extension = path.extname(originalName).toLowerCase();

  if (startsWith(data, [0xff, 0xd8, 0xff])) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP") {
    return { mimeType: "image/webp", extension: "webp" };
  }
  if (ascii(data, 0, 5) === "%PDF-") {
    return { mimeType: "application/pdf", extension: "pdf" };
  }
  if (startsWith(data, [0x50, 0x4b, 0x03, 0x04])) {
    // A DOCX is a ZIP whose manifest is present. Reject other ZIP files.
    if (extension === ".docx" && data.includes(Buffer.from("[Content_Types].xml"))) {
      return {
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        extension: "docx",
      };
    }
    return null;
  }
  if (extension === ".txt" && isUtf8Text(data)) {
    return { mimeType: "text/plain", extension: "txt" };
  }

  return null;
}
