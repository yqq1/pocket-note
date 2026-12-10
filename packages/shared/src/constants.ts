export const MEMO_STATUSES = ['pinned', 'normal', 'abandoned'] as const;
export type MemoStatus = (typeof MEMO_STATUSES)[number];

export const SYNC_EVENT_TYPES = [
  'connected',
  'memos:changed',
  'checklists:changed',
] as const;
export type SyncEventType = (typeof SYNC_EVENT_TYPES)[number];

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const IMAGE_URL_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const APP_UPDATE_URL_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const SSE_TICKET_TTL_MS = 60 * 1000; // 60 seconds
export const SOFT_DELETE_GRACE_MS = 10 * 60 * 1000; // 10 minutes before physical purge
export const UNDO_TOAST_MS = 5000; // 5 seconds client undo window

export const MAX_MEMO_CONTENT_LENGTH = 10_000;
export const MAX_MEMO_IMAGES = 9;
export const MAX_CHECKLIST_TITLE_LENGTH = 120;
export const MAX_ITEM_TITLE_LENGTH = 300;
export const MAX_ITEM_NOTE_LENGTH = 500;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;

export const HEADER_DEVICE_ID = 'x-device-id';
