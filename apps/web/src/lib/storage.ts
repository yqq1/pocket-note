import { Preferences } from '@capacitor/preferences';
import {
  EXPENSE_CATEGORY_IDS,
  type AppStats,
  type Checklist,
  type Expense,
  type ExpenseCategory,
  type Memo,
} from '@pocket-note/shared';
import { isNativeApp } from './platform';

const KEYS = {
  SERVER_URL: 'pn_server_url',
  TOKEN: 'pn_auth_token',
  DEVICE_ID: 'pn_device_id',
  THEME: 'pn_theme',
  LAST_EXPENSE_CATEGORY: 'pn_last_expense_category',
  CACHE_MEMOS: 'pn_cache_memos',
  CACHE_CHECKLISTS: 'pn_cache_checklists',
  CACHE_EXPENSES: 'pn_cache_expenses',
  CACHE_STATS: 'pn_cache_stats',
  CACHE_UPDATED_AT: 'pn_cache_updated_at',
} as const;

export type ThemeMode = 'system' | 'light' | 'dark';

async function readItem(key: string): Promise<string | null> {
  if (isNativeApp()) {
    const { value } = await Preferences.get({ key });
    return value;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeItem(key: string, value: string | null): Promise<void> {
  if (isNativeApp()) {
    if (value === null) {
      await Preferences.remove({ key });
    } else {
      await Preferences.set({ key, value });
    }
    return;
  }
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export async function getStoredServerUrl(): Promise<string> {
  const val = await readItem(KEYS.SERVER_URL);
  return val ?? '';
}

export async function setStoredServerUrl(url: string): Promise<void> {
  await writeItem(KEYS.SERVER_URL, normalizeServerUrl(url));
}

export async function getStoredToken(): Promise<string | null> {
  return readItem(KEYS.TOKEN);
}

export async function setStoredToken(token: string | null): Promise<void> {
  await writeItem(KEYS.TOKEN, token);
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await readItem(KEYS.DEVICE_ID);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  await writeItem(KEYS.DEVICE_ID, created);
  return created;
}

export async function getStoredTheme(): Promise<ThemeMode> {
  const val = await readItem(KEYS.THEME);
  if (val === 'light' || val === 'dark' || val === 'system') return val;
  return 'system';
}

export async function setStoredTheme(mode: ThemeMode): Promise<void> {
  await writeItem(KEYS.THEME, mode);
}

export function readLastExpenseCategorySync(): ExpenseCategory {
  try {
    const val = window.localStorage.getItem(KEYS.LAST_EXPENSE_CATEGORY);
    if (val && (EXPENSE_CATEGORY_IDS as readonly string[]).includes(val)) {
      return val as ExpenseCategory;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'food';
}

export function writeLastExpenseCategorySync(category: ExpenseCategory): void {
  try {
    window.localStorage.setItem(KEYS.LAST_EXPENSE_CATEGORY, category);
  } catch {
    // Ignore storage quota errors
  }
}

export async function readCachedMemos(): Promise<Memo[]> {
  const raw = await readItem(KEYS.CACHE_MEMOS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Memo[]) : [];
  } catch {
    return [];
  }
}

export async function writeCachedMemos(items: Memo[]): Promise<void> {
  await writeItem(KEYS.CACHE_MEMOS, JSON.stringify(items));
  await writeItem(KEYS.CACHE_UPDATED_AT, String(Date.now()));
}

export async function readCachedChecklists(): Promise<Checklist[]> {
  const raw = await readItem(KEYS.CACHE_CHECKLISTS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Checklist[]) : [];
  } catch {
    return [];
  }
}

export async function writeCachedChecklists(items: Checklist[]): Promise<void> {
  await writeItem(KEYS.CACHE_CHECKLISTS, JSON.stringify(items));
  await writeItem(KEYS.CACHE_UPDATED_AT, String(Date.now()));
}

export async function readCachedExpenses(): Promise<Expense[]> {
  const raw = await readItem(KEYS.CACHE_EXPENSES);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Expense[]) : [];
  } catch {
    return [];
  }
}

export async function writeCachedExpenses(items: Expense[]): Promise<void> {
  await writeItem(KEYS.CACHE_EXPENSES, JSON.stringify(items));
  await writeItem(KEYS.CACHE_UPDATED_AT, String(Date.now()));
}

export async function readCachedStats(): Promise<AppStats | null> {
  const raw = await readItem(KEYS.CACHE_STATS);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AppStats>;
    if (
      typeof parsed.startedAt === 'number' &&
      typeof parsed.memosCreated === 'number' &&
      typeof parsed.memosCompleted === 'number' &&
      typeof parsed.checklistItemsChecked === 'number' &&
      typeof parsed.checklistsCompleted === 'number'
    ) {
      return parsed as AppStats;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeCachedStats(stats: AppStats): Promise<void> {
  await writeItem(KEYS.CACHE_STATS, JSON.stringify(stats));
}

export async function readCacheUpdatedAt(): Promise<number | null> {
  const raw = await readItem(KEYS.CACHE_UPDATED_AT);
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export async function clearOfflineCache(): Promise<void> {
  await writeItem(KEYS.CACHE_MEMOS, null);
  await writeItem(KEYS.CACHE_CHECKLISTS, null);
  await writeItem(KEYS.CACHE_EXPENSES, null);
  await writeItem(KEYS.CACHE_STATS, null);
  await writeItem(KEYS.CACHE_UPDATED_AT, null);
}
