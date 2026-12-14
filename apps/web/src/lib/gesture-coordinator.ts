export type GestureOwner = 'idle' | 'pager' | 'sort' | 'scroll';

class GestureCoordinator {
  private owner: GestureOwner = 'idle';
  private touchId: number | null = null;

  getOwner(): GestureOwner {
    return this.owner;
  }

  isOwnedByOther(me: Exclude<GestureOwner, 'idle'>): boolean {
    return this.owner !== 'idle' && this.owner !== me;
  }

  claim(next: Exclude<GestureOwner, 'idle'>, touchId: number): boolean {
    if (this.owner === 'idle') {
      this.owner = next;
      this.touchId = touchId;
      return true;
    }
    return this.owner === next && this.touchId === touchId;
  }

  release(me: Exclude<GestureOwner, 'idle'>, touchId?: number): void {
    if (this.owner !== me) return;
    if (touchId !== undefined && this.touchId !== null && this.touchId !== touchId) {
      return;
    }
    this.owner = 'idle';
    this.touchId = null;
  }

  forceReset(): void {
    this.owner = 'idle';
    this.touchId = null;
  }
}

export const gestureCoordinator = new GestureCoordinator();

export function findTouchById(
  list: TouchList,
  id: number | null,
): Touch | null {
  if (id === null) return null;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t && t.identifier === id) return t;
  }
  return null;
}
