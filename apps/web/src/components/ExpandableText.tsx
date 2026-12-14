import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

const EXPAND_DURATION_MS = 220;
const COLLAPSE_DURATION_MS = 180;
const EASE_ENTER = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_FEEDBACK = 'cubic-bezier(0.2, 0, 0, 1)';

export function ExpandableText({ children }: { children: ReactNode }) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [clampApplied, setClampApplied] = useState(true);
  const [overflow, setOverflow] = useState(false);

  const animatingRef = useRef(false);
  const animRef = useRef<Animation | null>(null);
  const pendingStartHeightRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el || expanded || !clampApplied || animatingRef.current) return;
    const measure = () => {
      if (animatingRef.current) return;
      setOverflow(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, expanded, clampApplied]);

  useLayoutEffect(() => {
    const startHeight = pendingStartHeightRef.current;
    const wrapper = wrapperRef.current;
    const content = contentRef.current;
    if (startHeight === null || !wrapper || !content) return;
    pendingStartHeightRef.current = null;

    let targetHeight: number;
    if (expanded) {
      targetHeight = content.scrollHeight;
    } else {
      content.classList.add('text-preview');
      targetHeight = content.getBoundingClientRect().height;
      content.classList.remove('text-preview');
    }

    if (Math.abs(targetHeight - startHeight) < 1) {
      wrapper.style.height = '';
      wrapper.style.overflow = '';
      animatingRef.current = false;
      if (!expanded) setClampApplied(true);
      return;
    }

    const maxTravel = Math.max(240, (window.innerHeight || 800) * 0.9);
    const animStart =
      !expanded && startHeight - targetHeight > maxTravel
        ? targetHeight + maxTravel
        : startHeight;

    wrapper.style.overflow = 'hidden';
    const anim = wrapper.animate(
      [{ height: `${animStart}px` }, { height: `${targetHeight}px` }],
      {
        duration: expanded ? EXPAND_DURATION_MS : COLLAPSE_DURATION_MS,
        easing: expanded ? EASE_ENTER : EASE_FEEDBACK,
      },
    );
    animRef.current = anim;

    anim.onfinish = () => {
      if (animRef.current !== anim) return;
      animRef.current = null;
      animatingRef.current = false;
      wrapper.style.height = '';
      wrapper.style.overflow = '';
      if (!expanded) {
        setClampApplied(true);
      }
    };

    anim.oncancel = () => {
      if (animRef.current === anim) {
        animRef.current = null;
      }
    };
  }, [expanded]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
    };
  }, []);

  const handleToggle = () => {
    const nextExpanded = !expanded;
    if (prefersReducedMotion()) {
      animRef.current?.cancel();
      animRef.current = null;
      animatingRef.current = false;
      pendingStartHeightRef.current = null;
      if (wrapperRef.current) {
        wrapperRef.current.style.height = '';
        wrapperRef.current.style.overflow = '';
      }
      setExpanded(nextExpanded);
      setClampApplied(!nextExpanded);
      return;
    }

    const wrapper = wrapperRef.current;
    const currentHeight = wrapper
      ? wrapper.getBoundingClientRect().height
      : null;

    animRef.current?.cancel();
    animRef.current = null;

    if (currentHeight !== null) {
      animatingRef.current = true;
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
        </button>
      )}
    </>
  );
}
