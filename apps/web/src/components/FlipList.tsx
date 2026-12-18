import { Component, createRef, type ReactNode } from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

interface FlipListProps {
  layoutKey: string;
  children: ReactNode;
}

interface Position {
  el: HTMLElement;
  top: number;
  left: number;
  status: string | undefined;
  height: number;
  width: number;
}

interface Snapshot {
  positions: Map<string, Position>;
  scrollParent: HTMLElement | null;
  overflowAnchor: string;
}

const DEFAULT_MOVE = { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
const GROUP_MOVE = { duration: 440, easing: 'cubic-bezier(0.3, 0.38, 0.34, 1)' };

export class FlipList extends Component<FlipListProps, unknown, Snapshot | null> {
  private container = createRef<HTMLDivElement>();
  private animations = new Map<string, Animation>();

  private measure() {
    const positions = new Map<string, Position>();
    this.container.current
      ?.querySelectorAll<HTMLElement>('[data-flip-id]')
      .forEach((el) => {
        const { top, left, width, height } = el.getBoundingClientRect();
        if (el.dataset.flipId) {
          positions.set(el.dataset.flipId, { el, top, left, width, height, status: el.dataset.status });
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

  // A collapsed destination clips the real card. Keep a non-interactive copy
  // in the scrolling list only for the short departure, never in the pager root.
  private depart(prev: Position, top: number, destination: number, collapsed: boolean) {
    const container = this.container.current!;
    const bounds = container.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = 'memo-flight';
    layer.inert = true;
    const copy = prev.el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-flip-id');
    copy.removeAttribute('data-sort-id');
    copy.removeAttribute('data-entry');
    copy.style.cssText = `position:absolute;top:${top - bounds.top}px;left:${prev.left - bounds.left}px;width:${prev.width}px`;
    layer.append(copy);
    container.append(layer);
    const distance = destination - top - prev.height / 2;
    const dy = Math.sign(distance) * Math.min(Math.abs(distance), collapsed ? 180 : 56);
    const anim = copy.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translateY(${dy}px) scale(${collapsed ? '.7,.18' : '.96'})`, opacity: 0 },
    ], { duration: 340, easing: 'cubic-bezier(.32,.12,.48,1)' });
    anim.onfinish = anim.oncancel = () => {
      layer.remove();
      if (this.animations.get(prev.el.dataset.flipId!) === anim) {
        this.animations.delete(prev.el.dataset.flipId!);
      }
    };
    return anim;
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
    // Prevent Chromium from compensating a new group header before FLIP measures it.
    const overflowAnchor = scrollParent?.style.overflowAnchor ?? '';
    if (scrollParent) scrollParent.style.overflowAnchor = 'none';
    return {
      positions,
      scrollParent,
      overflowAnchor,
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

    const positions = this.measure();
    const viewport = snapshot.scrollParent?.getBoundingClientRect();
    if (snapshot.scrollParent) {
      snapshot.scrollParent.style.overflowAnchor = snapshot.overflowAnchor;
    }
    const groupChanged = Array.from(positions).some(([id, next]) => {
      const prev = snapshot.positions.get(id);
      return prev && prev.status !== next.status;
    });
    for (const [id, next] of positions) {
      const prev = snapshot.positions.get(id);
      if (!prev) continue;
      let dy = prev.top - next.top;
      const dx = prev.left - next.left;
      const migrating = prev.status !== next.status;
      if (!migrating && Math.abs(dy) < 1.5 && Math.abs(dx) < 1.5) continue;

      let arriving = false;
      if (migrating && viewport) {
        const top = prev.top;
        const visible = top < viewport.bottom && top + prev.height > viewport.top;
        const hidden = next.el.closest('.abandoned-collapse[inert]');
        if (hidden || next.top >= viewport.bottom || next.top + next.height <= viewport.top) {
          if (visible) {
            const button = hidden?.previousElementSibling?.getBoundingClientRect();
            const target = button ? button.top + button.height / 2 : next.top + next.height / 2;
            this.animations.set(id, this.depart(prev, top, target, Boolean(hidden)));
          }
          continue;
        }
        arriving = !visible;
        if (arriving) dy = Math.sign(dy) * Math.min(48, Math.abs(dy));
        next.el.classList.add('is-migrating');
      }

      const anim = next.el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)`, ...(arriving ? { opacity: 0 } : {}) },
          ...(migrating ? [{ scale: '1.012', offset: 0.45 }] : []),
          { transform: 'translate3d(0, 0, 0)' },
        ],
        groupChanged ? GROUP_MOVE : DEFAULT_MOVE,
      );
      this.animations.set(id, anim);
      const clear = () => {
        if (migrating) next.el.classList.remove('is-migrating');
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
