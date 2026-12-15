/** Server-controlled room names. Clients can never choose a room directly. */

export const userRoom = (userId: string): string => `user:${userId}`;

export const tenantStaffRoom = (tenantId: string): string => `tenant:${tenantId}:staff`;

/** Online agents of one tenant. Presence is membership of this room. */
export const tenantAgentsRoom = (tenantId: string): string => `tenant:${tenantId}:agents`;

/** One live-chat conversation: only the owning customer and assigned agent. */
export const liveChatRoom = (conversationId: string): string => `livechat:${conversationId}`;

export const ticketStaffRoom = (ticketId: string): string => `ticket:${ticketId}:staff`;

export const ticketCustomerRoom = (ticketId: string): string => `ticket:${ticketId}:customers`;

/** MongoDB ObjectId as a 24-character hex string. */
export const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

export const isObjectId = (value: unknown): value is string =>
  typeof value === "string" && OBJECT_ID_PATTERN.test(value);

/** Upper bound on ticket rooms a single socket may join. */
export const MAX_TICKET_SUBSCRIPTIONS = 50;
