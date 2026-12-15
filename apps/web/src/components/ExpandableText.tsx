import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

const EASE_EXPAND = 'cubic-bezier(0.32, 0.08, 0.24, 1)';
const EASE_COLLAPSE = 'cubic-bezier(0.3, 0, 0.25, 1)';

function releaseHeight(wrapper: HTMLElement) {
  wrapper.style.height = '';
  wrapper.style.overflow = '';
}

// Use the same eased progress for scroll and height so the next row never doubles back.
function followCollapse(wrapper: HTMLElement, distance: number, anim: Animation) {
  const pane = wrapper.closest<HTMLElement>(
    '.memos-scroll, .checklist-detail-scroll',
  );
  if (!pane) return;
  const hidden =
    pane.getBoundingClientRect().top - wrapper.getBoundingClientRect().top;
  if (hidden <= 0) return;

  // Native anchoring can otherwise move the focused toggle a second time.
  const anchor = pane.style.overflowAnchor;
  pane.style.overflowAnchor = 'none';
  const start = pane.scrollTop;
  const shift = Math.min(hidden + 16, distance, start);
  let previous = start;
  let frame = 0;
  const follow = () => {
    if (Math.abs(pane.scrollTop - previous) > 1) return;
    const progress = anim.effect?.getComputedTiming().progress ?? 1;
    previous = start - shift * progress;
    pane.scrollTop = previous;
    if (progress < 1) frame = requestAnimationFrame(follow);
  };
  frame = requestAnimationFrame(follow);
  return () => {
    cancelAnimationFrame(frame);
    pane.style.overflowAnchor = anchor;
  };
}

export function ExpandableText({ children }: { children: ReactNode }) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [clampApplied, setClampApplied] = useState(true);
  const [overflow, setOverflow] = useState(false);

  const pendingStartHeightRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el || !clampApplied) return;
    // Keep the final height until React has committed the four-line clamp.
    if (wrapperRef.current) releaseHeight(wrapperRef.current);
    const measure = () => {
      setOverflow(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, clampApplied]);

  useLayoutEffect(() => {
    const startHeight = pendingStartHeightRef.current;
    const wrapper = wrapperRef.current;
    const content = contentRef.current;
    if (startHeight === null || !wrapper || !content) return;
    pendingStartHeightRef.current = null;

    if (!expanded) content.classList.add('text-preview');
    const targetHeight = content.getBoundingClientRect().height;
    if (!expanded) content.classList.remove('text-preview');

    const clearEdge = () => {
      wrapper.classList.remove('is-revealing');
      wrapper.style.removeProperty('--preview-edge');
    };
    const settle = () => {
      clearEdge();
      if (expanded) releaseHeight(wrapper);
      else setClampApplied(true);
    };
    const distance = Math.abs(targetHeight - startHeight);
    if (distance < 1) {
      settle();
      return;
    }

    const travel = Math.min(1, distance / Math.max(1, window.innerHeight));
    const duration = expanded ? 280 + 80 * travel : 220 + 60 * travel;
    wrapper.style.height = `${targetHeight}px`;
    if (expanded) {
      wrapper.classList.add('is-revealing');
      wrapper.style.setProperty('--preview-edge', `${startHeight}px`);
    }
    const anim = wrapper.animate(
      [
        { height: `${startHeight}px`, '--edge-fade': '0px' },
        { '--edge-fade': '22px', offset: 0.25 },
        { '--edge-fade': '0px', height: `${targetHeight}px` },
      ],
      {
        duration,
        easing: expanded ? EASE_EXPAND : EASE_COLLAPSE,
      },
    );
    const stopFollowing = expanded
      ? undefined
      : followCollapse(wrapper, distance, anim);
    anim.onfinish = settle;

    return () => {
      stopFollowing?.();
      clearEdge();
      anim.onfinish = null;
      anim.cancel();
    };
  }, [expanded, clampApplied]);

  const handleToggle = () => {
    const nextExpanded = !expanded;
    const wrapper = wrapperRef.current;
    if (!wrapper || prefersReducedMotion()) {
      pendingStartHeightRef.current = null;
      if (wrapper) releaseHeight(wrapper);
      setClampApplied(!nextExpanded);
    } else {
      const currentHeight = wrapper.getBoundingClientRect().height;
      wrapper.style.height = `${currentHeight}px`;
      wrapper.style.overflow = 'hidden';
      pendingStartHeightRef.current = currentHeight;
      setClampApplied(false);
    }
    setExpanded(nextExpanded);
  };

  return (
    <>
      <div ref={wrapperRef} className="expandable-body">
        <div
          ref={contentRef}
          className={clampApplied ? 'text-preview' : undefined}
        >
          {children}
        </div>
      </div>
      {(expanded || overflow) && (
        <button
          type="button"
          className="link-btn text-preview-toggle"
          data-no-drag="true"
          aria-expanded={expanded}
          onClick={(event) => {
            event.stopPropagation();
            handleToggle();
          }}
        >
          {expanded ? '收起' : '展开全文'}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
