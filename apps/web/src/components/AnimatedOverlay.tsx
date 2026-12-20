import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from '../hooks/usePresence';

interface AnimatedOverlayProps {
  open: boolean;
  onClose: () => void;
  variant?: 'modal' | 'lightbox';
  fabSheet?: boolean;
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

export function AnimatedOverlay({
  open,
  onClose,
  variant = 'modal',
  fabSheet = false,
  ariaLabel,
  ariaLabelledBy,
  children,
}: AnimatedOverlayProps) {
  const overlayId = useId();
  const { rootRef: backdropRef, phase: state } = usePresence(open);
  const rendered = state !== null;
  const [superseded, setSuperseded] = useState(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const fallbackTriggerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (open) {
      const active = document.activeElement;
      if (backdropRef.current?.contains(active)) return;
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
    }
  }, [open, backdropRef]);

  const general = variant === 'modal' && !fabSheet;
  useLayoutEffect(() => {
    if (!general || (state !== 'entering' && state !== 'closing')) return;
    const panel = backdropRef.current?.querySelector<HTMLElement>('.modal-panel');
    const trigger = state === 'closing' ? fallbackTriggerRef.current : lastTriggerRef.current;
    if (!panel || !trigger?.isConnected) return;
    const rect = trigger.getBoundingClientRect();
    // At half scale, the centre travels halfway to the transform origin.
    const x = rect.left + rect.width / 2 - panel.offsetLeft;
    const y = rect.top + rect.height / 2 - panel.offsetTop;
    panel.style.transformOrigin = (2 * x - panel.offsetWidth / 2) + 'px ' +
      (2 * y - panel.offsetHeight / 2) + 'px';
  }, [general, state, backdropRef]);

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

  // Move focus into top-most open overlay once open (focus dialog container so
  // pointer-opened modals don't flash a loud ring on the close button; Tab moves right in).
  useEffect(() => {
    if (state !== 'open' || !open || !backdropRef.current) return;
    if (getTopOpenOverlayId() !== overlayId) return;
    const root = backdropRef.current;
    if (root.contains(document.activeElement)) return;
    if (variant === 'modal' && !fabSheet) {
      const panel = root.querySelector<HTMLElement>('.modal-panel');
      if (panel) {
        if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
        panel.focus({ preventScroll: true });
        return;
      }
    }
    root.focus({ preventScroll: true });
  }, [state, open, overlayId, variant, fabSheet]);

  // Keyboard (Escape + Tab trap) & background scroll lock scoped to top-most overlay
  useEffect(() => {
    if (!rendered) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (getTopOpenOverlayId() !== overlayId) return;
      if (e.key === 'Escape' && !e.isComposing) {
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

      if (overlayStack.length > 0 || document.activeElement !== document.body) return;

      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      } else if (fallback && fallback.isConnected) {
        fallback.focus({ preventScroll: true });
      }
    }
  }, [rendered, open]);

  if (!rendered) return null;

  const backdropClass =
    variant === 'lightbox' ? 'lightbox-backdrop' : 'modal-backdrop';

  return createPortal(
    <div
      ref={backdropRef}
      className={fabSheet ? `${backdropClass} fab-sheet` : backdropClass}
      data-general={general || undefined}
      data-state={state}
      data-superseded={superseded ? 'true' : undefined}
      inert={state === 'closing'}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
