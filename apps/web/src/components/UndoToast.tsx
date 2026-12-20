// Lucian UX/UI Prompt #470 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#470
import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { UNDO_TOAST_MS } from '@pocket-note/shared';
import { usePresence } from '../hooks/usePresence';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

const RING_CIRCUMFERENCE = 2 * Math.PI * 10;

interface UndoToastProps {
  toastKey: string | null;
  expiresAt?: number | null;
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  toastKey,
  expiresAt,
  message,
  onUndo,
  onDismiss,
}: UndoToastProps) {
  const { rootRef, phase } = usePresence(Boolean(toastKey));
  const targetEnd = useMemo(
    () => expiresAt ?? Date.now() + UNDO_TOAST_MS,
    [toastKey, expiresAt],
  );
  const last = useRef({ toastKey, message, targetEnd });
  if (toastKey) last.current = { toastKey, message, targetEnd };

  const fgRef = useRef<SVGCircleElement>(null);
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(UNDO_TOAST_MS / 1000));

  useEffect(() => {
    if (!toastKey) return;
    const endAt = last.current.targetEnd;
    let raf = 0;

    const paint = () => {
      const left = Math.max(0, endAt - Date.now());
      const frac = Math.min(1, left / UNDO_TOAST_MS);
      if (fgRef.current) {
        fgRef.current.style.strokeDasharray = `${(RING_CIRCUMFERENCE * frac).toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`;
      }
      setSecondsLeft(Math.max(1, Math.ceil(left / 1000)));
      if (left > 0 && !prefersReducedMotion()) {
        raf = requestAnimationFrame(paint);
      }
    };

    paint();
    const interval = prefersReducedMotion()
      ? window.setInterval(paint, 250)
      : null;

    return () => {
      cancelAnimationFrame(raf);
      if (interval !== null) window.clearInterval(interval);
    };
  }, [toastKey, targetEnd]);

  if (!phase) return null;

  return (
    <div
      ref={rootRef}
      className="ux undo-toast u470-pill-toast"
      data-state={phase}
      inert={!toastKey}
      role="status"
      aria-live="polite"
    >
      <span className="u470-rg" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle className="bg" cx="12" cy="12" r="10" />
          <circle ref={fgRef} className="fg" cx="12" cy="12" r="10" />
        </svg>
        <b>{secondsLeft}</b>
      </span>
      <span className="undo-toast-msg">{last.current.message}</span>
      <button
        type="button"
        className="undo-toast-btn u470-undo-btn"
        onClick={onUndo}
      >
        <svg className="u470-ar" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 3.5 2 6l2.5 2.5" />
          <path d="M2.5 6h7a4 4 0 0 1 0 8H7" />
        </svg>
        撤销
      </button>
      <button
        type="button"
        aria-label="关闭提示"
        style={{
          color: 'inherit',
          opacity: 0.7,
          display: 'inline-flex',
          flexShrink: 0,
        }}
        onClick={onDismiss}
      >
        <X size={15} />
      </button>
    </div>
  );
}
