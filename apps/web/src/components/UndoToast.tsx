import { useMemo, useRef, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { UNDO_TOAST_MS } from '@pocket-note/shared';
import { usePresence } from '../hooks/usePresence';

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
  const duration = useMemo(() => expiresAt
    ? Math.max(0, expiresAt - Date.now())
    : UNDO_TOAST_MS, [toastKey, expiresAt]);
  const last = useRef({ toastKey, message, duration });
  if (toastKey) last.current = { toastKey, message, duration };
  if (!phase) return null;

  return (
    <div
      ref={rootRef}
      className="undo-toast"
      data-state={phase}
      inert={!toastKey}
      role="status"
      aria-live="polite"
    >
      <span className="undo-toast-msg">{last.current.message}</span>
      <button type="button" className="undo-toast-btn" onClick={onUndo}>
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
      <span
        key={last.current.toastKey}
        className="undo-toast-bar"
        style={{ '--toast-duration': `${last.current.duration}ms` } as CSSProperties}
        aria-hidden="true"
      />
    </div>
  );
}
