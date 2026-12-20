import type {
  ExpenseCategory,
  ExpenseExportRange,
  MemoStatus,
  SyncEventType,
} from './constants.js';

export interface MemoImage {
  id: string;
  filename: string;
  url: string;
  width: number;
  height: number;
  sizeBytes: number;
  sortOrder: number;
}

export interface Memo {
  id: string;
  content: string;
  status: MemoStatus;
  pinnedAt: number | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  images: MemoImage[];
}

export interface ChecklistItem {
  id: string;
  checklistId: string;
  title: string;
  note: string;
  checked: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Checklist {
  id: string;
  title: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  totalCount: number;
  checkedCount: number;
  items: ChecklistItem[];
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: number;
}

export interface AuthMeResponse {
  authenticated: true;
  expiresAt: number;
}

export interface UploadedImageResponse {
  id: string;
  filename: string;
  url: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface SyncTicketResponse {
  ticket: string;
  expiresAt: number;
}

export interface SyncEventPayload {
  type: SyncEventType;
  deviceId: string | null;
  timestamp: number;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  retryAfterSec?: number;
}

export interface AppUpdateBundleInfo {
  version: string;
  sha256: string;
  sizeBytes: number;
  builtAt: number;
  commit: string | null;
  downloadUrl: string;
}

export interface AppUpdateLatestResponse {
  available: boolean;
  bundle: AppUpdateBundleInfo | null;
}

export interface AppStats {
  startedAt: number;
  memosCreated: number;
  memosCompleted: number;
  checklistItemsChecked: number;
  checklistsCompleted: number;
}

export interface Expense {
  id: string;
  amountCents: number;
  category: ExpenseCategory;
  note: string;
  spentDate: string; // YYYY-MM-DD (local date)
  createdAt: number;
  updatedAt: number;
}

export interface ExpenseExportCategorySummary {
  category: string;
  label: string;
  totalCents: number;
  count: number;
  ratio: number;
}

export interface ExpenseExportMonthSummary {
  month: string; // YYYY-MM
  totalCents: number;
  count: number;
}

export interface ExpenseExportPayload {
  version: 1;
  generatedAt: number;
  currency: 'CNY';
  range: ExpenseExportRange;
  dateFrom: string | null;
  dateTo: string | null;
  totalCents: number;
  count: number;
  byCategory: ExpenseExportCategorySummary[];
  byMonth: ExpenseExportMonthSummary[];
  items: Expense[];
  promptText: string;
}
