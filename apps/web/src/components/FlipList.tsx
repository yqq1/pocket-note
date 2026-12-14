import { Component, createRef, type ReactNode } from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

interface FlipListProps {
  layoutKey: string;
  children: ReactNode;
}

interface Snapshot {
  positions: Map<string, { el: HTMLElement; top: number; left: number }>;
  scrollParent: HTMLElement | null;
  scrollTop: number;
}

const FLIP_DURATION_MS = 220;
const FLIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export class FlipList extends Component<FlipListProps, unknown, Snapshot | null> {
  private container = createRef<HTMLDivElement>();
  private animations = new Map<string, Animation>();

  private measure(): Map<
    string,
    { el: HTMLElement; top: number; left: number }
  > {
    const positions = new Map<
      string,
      { el: HTMLElement; top: number; left: number }
    >();
    this.container.current
      ?.querySelectorAll<HTMLElement>('[data-flip-id]')
      .forEach((el) => {
        const { top, left } = el.getBoundingClientRect();
        if (el.dataset.flipId) {
          positions.set(el.dataset.flipId, { el, top, left });
        }
      });
    return positions;
  }

  private cancelAllAnimations() {
    for (const anim of this.animations.values()) {
      anim.cancel();
    }
    this.animations.clear();
  }

  componentWillUnmount() {
    this.cancelAllAnimations();
  }

  getSnapshotBeforeUpdate(previous: FlipListProps): Snapshot | null {
    if (previous.layoutKey === this.props.layoutKey) return null;
    // Skip FLIP when entering or leaving drag-sort (useSortableList runs its own drop settlement)
    if (previous.layoutKey === 'dragging' || this.props.layoutKey === 'dragging') {
      return null;
    }
    if (prefersReducedMotion()) return null;

    const positions = this.measure();
    if (positions.size === 0) return null;

    const scrollParent =
      this.container.current?.closest<HTMLElement>('.memos-scroll') ?? null;
    return {
      positions,
      scrollParent,
      scrollTop: scrollParent?.scrollTop ?? 0,
    };
  }

  componentDidUpdate(
    _previous: FlipListProps,
    _state: unknown,
    snapshot?: Snapshot | null,
  ) {
    if (!snapshot?.positions.size) return;

    // Cancel any active WAAPI animations before measuring settled DOM coordinates
    this.cancelAllAnimations();

    const scrollDelta = snapshot.scrollParent
      ? snapshot.scrollParent.scrollTop - snapshot.scrollTop
      : 0;

    for (const [id, next] of this.measure()) {
      const prev = snapshot.positions.get(id);
      if (!prev) continue;
      const dy = prev.top - next.top - scrollDelta;
      const dx = prev.left - next.left;
      if (Math.abs(dy) < 1.5 && Math.abs(dx) < 1.5) continue;

      const anim = next.el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: FLIP_DURATION_MS, easing: FLIP_EASING },
      );
      this.animations.set(id, anim);
      const clear = () => {
        if (this.animations.get(id) === anim) {
          this.animations.delete(id);
        }
      };
      anim.onfinish = clear;
      anim.oncancel = clear;
    }
  }

  render() {
    return (
      <div className="memos-container" ref={this.container}>
        {this.props.children}
      </div>
    );
  }
}
