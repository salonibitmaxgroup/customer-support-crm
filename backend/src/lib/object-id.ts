const OBJECT_ID_HEX = /^[a-f0-9]{24}$/i;

/**
 * Return the 24-character hex form of an ObjectId-like value.
 *
 * MongoDB documents normally hold ObjectId instances, but imported or legacy
 * data can hold the extended-JSON shape ({ $oid: "..." }) or a plain string.
 * Callers use this before passing an id to Mongoose, so malformed values are
 * skipped instead of raising a CastError.
 */
export function normalizeObjectId(value: unknown): string | undefined {
  if (value == null) return undefined;

  if (typeof value === "string") {
    return OBJECT_ID_HEX.test(value) ? value.toLowerCase() : undefined;
  }

  if (typeof value === "object") {
    const oid = (value as { $oid?: unknown }).$oid;
    if (typeof oid === "string" && OBJECT_ID_HEX.test(oid)) return oid.toLowerCase();

    const toString = (value as { toString?: unknown }).toString;
    if (typeof toString === "function") {
      const text: unknown = toString.call(value);
      if (typeof text === "string" && OBJECT_ID_HEX.test(text)) return text.toLowerCase();
    }
  }

  return undefined;
}
