import type { SyncEventPayload } from '@pocket-note/shared';
import type { ApiClient } from './api-client';

export interface SseClientOptions {
  api: ApiClient;
  deviceId: string;
  onEvent: (event: SyncEventPayload) => void;
  onStatusChange: (connected: boolean) => void;
}

export class SseClient {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private disposed = false;
  private backoffMs = 1500;

  constructor(private readonly opts: SseClientOptions) {}

  start(): void {
    this.disposed = false;
    void this.connect();
  }

  stop(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.opts.onStatusChange(false);
  }

  private async connect(): Promise<void> {
    if (this.disposed) return;
    if (this.source) {
      this.source.close();
      this.source = null;
    }

    try {
      const { ticket } = await this.opts.api.issueSyncTicket();
      if (this.disposed) return;

      const url = this.opts.api.resolveUrl(
        `/api/sync/events?ticket=${encodeURIComponent(ticket)}`,
      );
      const source = new EventSource(url);
      this.source = source;

      source.addEventListener('connected', () => {
        this.backoffMs = 1500;
        this.opts.onStatusChange(true);
      });

      const handleDataEvent = (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data) as SyncEventPayload;
          // Ignore echoes originated by this exact device
          if (payload.deviceId && payload.deviceId === this.opts.deviceId) {
            return;
          }
          this.opts.onEvent(payload);
        } catch {
          // Ignore malformed event
        }
      };

      source.addEventListener('memos:changed', handleDataEvent);
      source.addEventListener('checklists:changed', handleDataEvent);
      source.addEventListener('expenses:changed', handleDataEvent);

      source.onerror = () => {
        source.close();
        if (this.source === source) {
          this.source = null;
        }
        this.opts.onStatusChange(false);
        this.scheduleReconnect();
      };
    } catch {
      this.opts.onStatusChange(false);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 1.8, 15_000);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }
}
