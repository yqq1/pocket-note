import {
  useEffect,
  useId,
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

interface OverlayEntry {
  id: string;
  open: boolean;
  variant: 'modal' | 'lightbox';
  trigger: HTMLElement | null;
  fallbackTrigger: HTMLElement | null;
}

const overlayStack: OverlayEntry[] = [];
const stackListeners = new Set<() => void>();

function notifyOverlayStack() {
  document.body.classList.toggle('overlay-open', overlayStack.length > 0);
  for (const listener of stackListeners) {
    listener();
  }
}

function getTopOpenOverlayId(): string | null {
  for (let i = overlayStack.length - 1; i >= 0; i--) {
    const entry = overlayStack[i];
    if (entry?.open) return entry.id;
  }
  return null;
}

function hasOtherOpenModal(selfId: string): boolean {
  return overlayStack.some(
    (entry) => entry.id !== selfId && entry.open && entry.variant === 'modal',
  );
}

const FOCUSABLE_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Interruptible modal/sheet/lightbox overlay with stack-aware focus & backdrop lifecycle:
 * - Coordinated overlayStack prevents body.overlay-open flicker, backdrop double-dimming, and focus theft across chained modals.
 * - First-frame close detects no running opacity transition via getAnimations() and unmounts immediately without waiting 2500ms.
 * - Traps Tab focus in top-most open dialog and restores trigger (or parent trigger) focus only when stack empties.
 */
export function AnimatedOverlay({
  open,
  onClose,
  variant = 'modal',
  ariaLabel,
  ariaLabelledBy,
  children,
}: AnimatedOverlayProps) {
  const overlayId = useId();
  const [rendered, setRendered] = useState(open);
  const [state, setState] = useState<'entering' | 'open' | 'closing'>(
    open ? 'open' : 'closing',
  );
  const [superseded, setSuperseded] = useState(false);

  const backdropRef = useRef<HTMLDivElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const fallbackTriggerRef = useRef<HTMLElement | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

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
        const insideExistingDialog = Boolean(active.closest('[role="dialog"]'));
        lastTriggerRef.current = active;
        if (insideExistingDialog) {
          const parentEntry = overlayStack[overlayStack.length - 1];
          fallbackTriggerRef.current =
            parentEntry?.fallbackTrigger ?? parentEntry?.trigger ?? null;
        } else {
          fallbackTriggerRef.current = active;
        }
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

      const checkRaf = window.requestAnimationFrame(() => {
        const anims = backdropRef.current?.getAnimations({ subtree: false });
        if (!anims || anims.length === 0) {
          clearFallback();
          setRendered(false);
        }
      });

      // Generous fallback so 10x slow-motion CDP audits still finish cleanly via transitionend
      fallbackTimerRef.current = window.setTimeout(() => {
        fallbackTimerRef.current = null;
        setRendered(false);
      }, 2500);

      return () => {
        window.cancelAnimationFrame(checkRaf);
      };
    }
    return undefined;
  }, [open, rendered]);

  // Register in global overlayStack while rendered
  useEffect(() => {
    if (!rendered) return;
    const existingIdx = overlayStack.findIndex((e) => e.id === overlayId);
    const entry: OverlayEntry = {
      id: overlayId,
      open,
      variant,
      trigger: lastTriggerRef.current,
      fallbackTrigger: fallbackTriggerRef.current,
    };
    if (existingIdx >= 0) {
      overlayStack[existingIdx] = entry;
    } else {
      overlayStack.push(entry);
    }
    notifyOverlayStack();

    return () => {
      const idx = overlayStack.findIndex((e) => e.id === overlayId);
      if (idx >= 0) {
        overlayStack.splice(idx, 1);
      }
      notifyOverlayStack();
    };
  }, [rendered, open, variant, overlayId]);

  // Keep superseded flag synced for stacked modal transitions (prevents double-darkening flash)
  useEffect(() => {
    if (!rendered || variant !== 'modal') {
      setSuperseded(false);
      return;
    }
    const sync = () => {
      setSuperseded(!open && hasOtherOpenModal(overlayId));
    };
    sync();
    stackListeners.add(sync);
    return () => {
      stackListeners.delete(sync);
    };
  }, [rendered, open, variant, overlayId]);

  // Move focus into top-most open overlay once open
  useEffect(() => {
    if (state !== 'open' || !open || !backdropRef.current) return;
    if (getTopOpenOverlayId() !== overlayId) return;
    const root = backdropRef.current;
    if (root.contains(document.activeElement)) return;
    const firstFocusable = root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    if (firstFocusable) {
      firstFocusable.focus({ preventScroll: true });
    } else {
      root.focus({ preventScroll: true });
    }
  }, [state, open, overlayId]);

  // Keyboard (Escape + Tab trap) & background scroll lock scoped to top-most overlay
  useEffect(() => {
    if (!rendered) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (getTopOpenOverlayId() !== overlayId) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && backdropRef.current) {
        const focusables = Array.from(
          backdropRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) {
          e.preventDefault();
          backdropRef.current.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;
        if (!backdropRef.current.contains(active)) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        } else if (e.shiftKey && (active === first || active === backdropRef.current)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    const canScrollTarget = (target: EventTarget | null, deltaY: number) => {
      if (!(target instanceof Element)) return false;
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
      if (getTopOpenOverlayId() !== overlayId) return;
      if (!canScrollTarget(e.target, e.deltaY)) {
        e.preventDefault();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (getTopOpenOverlayId() !== overlayId) return;
      if (!(e.target instanceof Element)) return;
      const panel = e.target.closest<HTMLElement>('.modal-panel');
      if (!panel || panel.scrollHeight <= panel.clientHeight) {
        if (e.cancelable) e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [rendered, onClose, overlayId]);

  // Restore focus only when no other overlay remains open on top
  useEffect(() => {
    if (!rendered && !open) {
      const target = lastTriggerRef.current;
      const fallback = fallbackTriggerRef.current;
      lastTriggerRef.current = null;
      fallbackTriggerRef.current = null;

      if (overlayStack.length > 0) return;

      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      } else if (fallback && fallback.isConnected) {
        fallback.focus({ preventScroll: true });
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

  const handleTransitionCancel = (e: TransitionEvent<HTMLDivElement>) => {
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
      data-superseded={superseded ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      onTransitionEnd={handleTransitionEnd}
      onTransitionCancel={handleTransitionCancel}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
