import { Component, createRef, type ReactNode } from 'react';

interface FlipListProps {
  layoutKey: string;
  children: ReactNode;
}

type Snapshot = Map<string, { el: HTMLElement; top: number; left: number }>;

export class FlipList extends Component<FlipListProps, unknown, Snapshot | null> {
  private container = createRef<HTMLDivElement>();

  private measure(): Snapshot {
    const positions: Snapshot = new Map();
    this.container.current?.querySelectorAll<HTMLElement>('[data-flip-id]').forEach((el) => {
      const { top, left } = el.getBoundingClientRect();
      if (el.dataset.flipId) positions.set(el.dataset.flipId, { el, top, left });
    });
    return positions;
  }

  getSnapshotBeforeUpdate(previous: FlipListProps) {
    if (previous.layoutKey === this.props.layoutKey) return null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    return this.measure();
  }

  componentDidUpdate(_previous: FlipListProps, _state: unknown, positions?: Snapshot | null) {
    if (!positions?.size) return;

    for (const [id, next] of this.measure()) {
      const prev = positions.get(id);
      if (!prev) continue;
      const dy = prev.top - next.top;
      const dx = prev.left - next.left;
      if (Math.abs(dy) < 2 && Math.abs(dx) < 2) continue;

      next.el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
  }

  render() {
    return <div className="memos-container" ref={this.container}>{this.props.children}</div>;
  }
}
