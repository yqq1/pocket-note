import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type TransitionEvent,
} from 'react';
import { createPortal } from 'react-dom';

interface AnimatedOverlayProps {
  open: boolean;
  onClose: () => void;
  variant?: 'modal' | 'lightbox';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: ReactNode;
}

/**
 * Interruptible modal/sheet/lightbox overlay implementing oil-motion-effect Recipes #3 & #4:
 * - Waits for CSS transitionend (with generous fallback so 10x slow-motion never desyncs).
 * - Rapid open/close cancels pending exit immediately and resumes cleanly.
 * - Moves focus inside dialog on open, locks page + inner scroll panes, closes on Escape, restores lastTrigger focus on exit.
 */
export function AnimatedOverlay({
  open,
  onClose,
  variant = 'modal',
  ariaLabel,
  ariaLabelledBy,
  children,
}: AnimatedOverlayProps) {
  const [rendered, setRendered] = useState(open);
  const [state, setState] = useState<'entering' | 'open' | 'closing'>(
    open ? 'open' : 'closing',
  );

  const backdropRef = useRef<HTMLDivElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  const clearFallback = () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      clearFallback();
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) {
        lastTriggerRef.current = active;
      }
      setRendered(true);
      setState('entering');
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setState('open');
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    } else if (rendered) {
      setState('closing');
      clearFallback();
      // Generous fallback so 10x slow-motion CDP audits finish cleanly via transitionend
      fallbackTimerRef.current = window.setTimeout(() => {
        fallbackTimerRef.current = null;
        setRendered(false);
      }, 2500);
    }
    return undefined;
  }, [open, rendered]);

  // Move focus into overlay once open if focus isn't already inside it
  useEffect(() => {
    if (state !== 'open' || !backdropRef.current) return;
    const root = backdropRef.current;
    if (root.contains(document.activeElement)) return;
    const firstFocusable = root.querySelector<HTMLElement>(
      'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (firstFocusable) {
      firstFocusable.focus({ preventScroll: true });
    } else {
      root.focus({ preventScroll: true });
    }
  }, [state]);

  // Prevent background scroll chaining without toggling overflow:hidden (avoids Windows scrollbar layout shift) + Escape key
  useEffect(() => {
    if (!rendered) return;
    document.body.classList.add('overlay-open');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const canScrollTarget = (target: EventTarget | null, deltaY: number) => {
      if (!(target instanceof HTMLElement)) return false;
      const panel = target.closest<HTMLElement>('.modal-panel');
      if (!panel) return false;
      if (panel.scrollHeight <= panel.clientHeight) return false;
      if (deltaY < 0 && panel.scrollTop <= 0) return false;
      if (
        deltaY > 0 &&
        panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1
      ) {
        return false;
      }
      return true;
    };

    const onWheel = (e: WheelEvent) => {
      if (!canScrollTarget(e.target, e.deltaY)) {
        e.preventDefault();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!(e.target instanceof HTMLElement)) return;
      const panel = e.target.closest<HTMLElement>('.modal-panel');
      if (!panel || panel.scrollHeight <= panel.clientHeight) {
        if (e.cancelable) e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });

    return () => {
      document.body.classList.remove('overlay-open');
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [rendered, onClose]);

  // Restore focus to trigger element once fully closed
  useEffect(() => {
    if (!rendered && !open && lastTriggerRef.current) {
      const target = lastTriggerRef.current;
      lastTriggerRef.current = null;
      if (target.isConnected) {
        target.focus({ preventScroll: true });
      }
    }
  }, [rendered, open]);

  useEffect(() => clearFallback, []);

  if (!rendered) return null;

  const handleTransitionEnd = (e: TransitionEvent<HTMLDivElement>) => {
    if (
      state === 'closing' &&
      e.target === backdropRef.current &&
      e.propertyName === 'opacity'
    ) {
      clearFallback();
      setRendered(false);
    }
  };

  const backdropClass =
    variant === 'lightbox' ? 'lightbox-backdrop' : 'modal-backdrop';

  return createPortal(
    <div
      ref={backdropRef}
      className={backdropClass}
      data-state={state}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      onTransitionEnd={handleTransitionEnd}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
