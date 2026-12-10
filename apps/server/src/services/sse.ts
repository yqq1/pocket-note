import type { SyncEventPayload, SyncEventType } from '@pocket-note/shared';

type Subscriber = (payload: SyncEventPayload) => void;

export class SseBroker {
  private readonly subscribers = new Set<Subscriber>();

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  broadcast(type: SyncEventType, deviceId: string | null): void {
    const payload: SyncEventPayload = {
      type,
      deviceId,
      timestamp: Date.now(),
    };
    for (const fn of this.subscribers) {
      try {
        fn(payload);
      } catch {
        this.subscribers.delete(fn);
      }
    }
  }

  get clientCount(): number {
    return this.subscribers.size;
  }
}
