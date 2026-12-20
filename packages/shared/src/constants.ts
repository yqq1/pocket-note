export const MEMO_STATUSES = ['pinned', 'normal', 'abandoned'] as const;
export type MemoStatus = (typeof MEMO_STATUSES)[number];

export const SYNC_EVENT_TYPES = [
  'connected',
  'memos:changed',
  'checklists:changed',
  'expenses:changed',
] as const;
export type SyncEventType = (typeof SYNC_EVENT_TYPES)[number];

export const EXPENSE_CATEGORIES = [
  { id: 'food', label: '餐饮' },
  { id: 'beauty', label: '美妆' },
  { id: 'entertainment', label: '娱乐' },
  { id: 'other', label: '其他' },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['id'];
export const EXPENSE_CATEGORY_IDS = EXPENSE_CATEGORIES.map((c) => c.id) as [
  ExpenseCategory,
  ...ExpenseCategory[],
];

export const EXPENSE_EXPORT_RANGES = [
  'this_month',
  'last_month',
  'last_3_months',
  'all',
] as const;
export type ExpenseExportRange = (typeof EXPENSE_EXPORT_RANGES)[number];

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
export const MAX_EXPENSE_NOTE_LENGTH = 120;
export const MAX_EXPENSE_AMOUNT_CENTS = 100_000_000; // 1,000,000.00 CNY

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;

export const HEADER_DEVICE_ID = 'x-device-id';
