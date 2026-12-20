import {
  HEADER_DEVICE_ID,
  type ApiErrorResponse,
  type AppStats,
  type AppUpdateLatestResponse,
  type AuthMeResponse,
  type AuthSessionResponse,
  type Checklist,
  type ChecklistItem,
  type CreateChecklistInput,
  type CreateChecklistItemInput,
  type CreateExpenseInput,
  type CreateMemoInput,
  type Expense,
  type ExpenseExportPayload,
  type ExpenseExportRange,
  type Memo,
  type SyncTicketResponse,
  type UpdateChecklistInput,
  type UpdateChecklistItemInput,
  type UpdateExpenseInput,
  type UpdateMemoInput,
  type UploadedImageResponse,
} from '@pocket-note/shared';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly retryAfterSec?: number,
    public readonly isNetworkError = false,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientConfig {
  getBaseUrl: () => string;
  getToken: () => string | null;
  getDeviceId: () => string;
  onUnauthorized?: () => void;
}

export class ApiClient {
  constructor(private readonly cfg: ApiClientConfig) {}

  resolveUrl(path: string): string {
    if (/^https?:\/\//i.test(path)) return path;
    const base = this.cfg.getBaseUrl().replace(/\/+$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return base ? `${base}${normalizedPath}` : normalizedPath;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = 10_000,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    const headers = new Headers(init.headers);
    const token = this.cfg.getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const deviceId = this.cfg.getDeviceId();
    if (deviceId) {
      headers.set(HEADER_DEVICE_ID, deviceId);
    }
    if (
      init.body &&
      !(init.body instanceof FormData) &&
      !headers.has('Content-Type')
    ) {
      headers.set('Content-Type', 'application/json');
    }

    let res: Response;
    try {
      res = await fetch(this.resolveUrl(path), {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch {
      window.clearTimeout(timer);
      throw new ApiError('无法连接到服务器，当前可能处于离线状态', 0, 'NETWORK_ERROR', undefined, true);
    } finally {
      window.clearTimeout(timer);
    }

    const contentType = res.headers.get('content-type') ?? '';
    const data = contentType.includes('application/json')
      ? ((await res.json().catch(() => null)) as unknown)
      : null;

    if (!res.ok) {
      const errBody = (data ?? {}) as Partial<ApiErrorResponse>;
      if (res.status === 401 && token && token === this.cfg.getToken() && path !== '/api/auth/login') {
        this.cfg.onUnauthorized?.();
      }
      throw new ApiError(
        errBody.error || `请求失败 (${res.status})`,
        res.status,
        errBody.code,
        errBody.retryAfterSec,
      );
    }

    return data as T;
  }

  async checkHealth(baseUrlOverride?: string): Promise<{ ok: boolean; timestamp: number }> {
    const url = baseUrlOverride !== undefined
      ? `${baseUrlOverride.replace(/\/+$/, '')}/api/health`
      : this.resolveUrl('/api/health');

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new ApiError(`服务器返回异常状态 ${res.status}`, res.status);
      }
      return (await res.json()) as { ok: boolean; timestamp: number };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('连接失败，请检查服务器 IP、端口和防火墙设置', 0, 'NETWORK_ERROR', undefined, true);
    } finally {
      window.clearTimeout(timer);
    }
  }

  login(password: string, deviceLabel?: string): Promise<AuthSessionResponse> {
    return this.request<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password, deviceLabel }),
    });
  }

  me(): Promise<AuthMeResponse> {
    return this.request<AuthMeResponse>('/api/auth/me');
  }

  logout(): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
  }

  async listMemos(q = ''): Promise<Memo[]> {
    const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    const res = await this.request<{ items: Memo[] }>(`/api/memos${query}`);
    return res.items.map((m) => ({
      ...m,
      images: m.images.map((img) => ({
        ...img,
        url: this.resolveUrl(img.url),
      })),
    }));
  }

  async createMemo(input: CreateMemoInput): Promise<Memo> {
    const res = await this.request<{ item: Memo }>('/api/memos', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return {
      ...res.item,
      images: res.item.images.map((img) => ({
        ...img,
        url: this.resolveUrl(img.url),
      })),
    };
  }

  async updateMemo(id: string, input: UpdateMemoInput): Promise<Memo> {
    const res = await this.request<{ item: Memo }>(`/api/memos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return {
      ...res.item,
      images: res.item.images.map((img) => ({
        ...img,
        url: this.resolveUrl(img.url),
      })),
    };
  }

  deleteMemo(id: string): Promise<{ ok: boolean; id: string }> {
    return this.request(`/api/memos/${id}`, { method: 'DELETE' });
  }

  restoreMemo(id: string): Promise<Memo> {
    return this.request<{ item: Memo }>(`/api/memos/${id}/restore`, {
      method: 'POST',
    }).then((res) => ({
      ...res.item,
      images: res.item.images.map((img) => ({
        ...img,
        url: this.resolveUrl(img.url),
      })),
    }));
  }

  reorderMemos(status: Memo['status'], ids: string[]): Promise<{ ok: boolean }> {
    return this.request('/api/memos/reorder', {
      method: 'POST',
      body: JSON.stringify({ status, ids }),
    });
  }

  async uploadImage(file: File): Promise<UploadedImageResponse> {
    const form = new FormData();
    form.append('file', file);
    const res = await this.request<UploadedImageResponse>(
      '/api/uploads',
      {
        method: 'POST',
        body: form,
      },
      30_000,
    );
    return {
      ...res,
      url: this.resolveUrl(res.url),
    };
  }

  async listChecklists(): Promise<Checklist[]> {
    const res = await this.request<{ items: Checklist[] }>('/api/checklists');
    return res.items;
  }

  async createChecklist(input: CreateChecklistInput): Promise<Checklist> {
    const res = await this.request<{ item: Checklist }>('/api/checklists', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.item;
  }

  async updateChecklist(
    id: string,
    input: UpdateChecklistInput,
  ): Promise<Checklist> {
    const res = await this.request<{ item: Checklist }>(`/api/checklists/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.item;
  }

  deleteChecklist(id: string): Promise<{ ok: boolean; id: string }> {
    return this.request(`/api/checklists/${id}`, { method: 'DELETE' });
  }

  reorderChecklists(ids: string[]): Promise<{ ok: boolean }> {
    return this.request('/api/checklists/reorder', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  async resetChecklist(id: string): Promise<Checklist> {
    const res = await this.request<{ item: Checklist }>(
      `/api/checklists/${id}/reset`,
      { method: 'POST' },
    );
    return res.item;
  }

  async duplicateChecklist(id: string): Promise<Checklist> {
    const res = await this.request<{ item: Checklist }>(
      `/api/checklists/${id}/duplicate`,
      { method: 'POST' },
    );
    return res.item;
  }

  createChecklistItem(
    checklistId: string,
    input: CreateChecklistItemInput,
  ): Promise<{ item: ChecklistItem; checklist: Checklist }> {
    return this.request(`/api/checklists/${checklistId}/items`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateChecklistItem(
    checklistId: string,
    itemId: string,
    input: UpdateChecklistItemInput,
  ): Promise<{ item: ChecklistItem; checklist: Checklist }> {
    return this.request(`/api/checklists/${checklistId}/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  deleteChecklistItem(
    checklistId: string,
    itemId: string,
  ): Promise<{ ok: boolean; id: string }> {
    return this.request(`/api/checklists/${checklistId}/items/${itemId}`, {
      method: 'DELETE',
    });
  }

  reorderChecklistItems(
    checklistId: string,
    ids: string[],
  ): Promise<{ ok: boolean; checklist: Checklist }> {
    return this.request(`/api/checklists/${checklistId}/items/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  issueSyncTicket(): Promise<SyncTicketResponse> {
    return this.request<SyncTicketResponse>('/api/sync/ticket', {
      method: 'POST',
    });
  }

  async getLatestAppUpdate(): Promise<AppUpdateLatestResponse> {
    const res = await this.request<AppUpdateLatestResponse>(
      '/api/app-update/latest',
      { cache: 'no-store' },
    );
    if (!res.available || !res.bundle) {
      return { available: false, bundle: null };
    }
    return {
      available: true,
      bundle: {
        ...res.bundle,
        downloadUrl: this.resolveUrl(res.bundle.downloadUrl),
      },
    };
  }

  getStats(): Promise<AppStats> {
    return this.request<AppStats>('/api/stats', { cache: 'no-store' });
  }

  async listExpenses(params?: {
    month?: string;
    from?: string;
    to?: string;
  }): Promise<Expense[]> {
    const qs = new URLSearchParams();
    if (params?.month) qs.set('month', params.month);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await this.request<{ items: Expense[] }>(`/api/expenses${suffix}`);
    return res.items;
  }

  async createExpense(input: CreateExpenseInput): Promise<Expense> {
    const res = await this.request<{ item: Expense }>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.item;
  }

  async updateExpense(id: string, input: UpdateExpenseInput): Promise<Expense> {
    const res = await this.request<{ item: Expense }>(`/api/expenses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.item;
  }

  deleteExpense(id: string): Promise<{ ok: boolean; id: string; deletedAt: number }> {
    return this.request(`/api/expenses/${id}`, { method: 'DELETE' });
  }

  async restoreExpense(id: string): Promise<Expense> {
    const res = await this.request<{ item: Expense }>(
      `/api/expenses/${id}/restore`,
      { method: 'POST' },
    );
    return res.item;
  }

  exportExpenses(
    range: ExpenseExportRange,
    today: string,
  ): Promise<ExpenseExportPayload> {
    const qs = new URLSearchParams({ range, today, format: 'json' });
    return this.request<ExpenseExportPayload>(
      `/api/expenses/export?${qs.toString()}`,
      { cache: 'no-store' },
    );
  }
}
