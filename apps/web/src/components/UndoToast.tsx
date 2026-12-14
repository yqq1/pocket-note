import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { UNDO_TOAST_MS } from '@pocket-note/shared';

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
  const [rendered, setRendered] = useState(Boolean(toastKey));
  const [closing, setClosing] = useState(false);
  const lastKeyRef = useRef<string | null>(toastKey);
  const lastMessageRef = useRef(message);
  const lastDurationRef = useRef(UNDO_TOAST_MS);
  const exitTimerRef = useRef<number | null>(null);

  if (toastKey) {
    lastKeyRef.current = toastKey;
    lastMessageRef.current = message;
  }

  useEffect(() => {
    if (toastKey) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      lastDurationRef.current = expiresAt
        ? Math.max(200, expiresAt - Date.now())
        : UNDO_TOAST_MS;
      setRendered(true);
      setClosing(false);
    } else if (rendered) {
      setClosing(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setRendered(false);
        setClosing(false);
      }, 150);
    }
  }, [toastKey, expiresAt, rendered]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  if (!rendered) return null;

  const activeKey = toastKey ?? lastKeyRef.current ?? 'undo';
  const durationMs = expiresAt && toastKey
    ? Math.max(200, expiresAt - Date.now())
    : lastDurationRef.current;

  return (
    <div
      className="undo-toast"
      data-state={closing ? 'closing' : 'open'}
      role="status"
      aria-live="polite"
      onTransitionEnd={(e) => {
        if (closing && e.target === e.currentTarget && e.propertyName === 'opacity') {
          if (exitTimerRef.current !== null) {
            window.clearTimeout(exitTimerRef.current);
            exitTimerRef.current = null;
          }
          setRendered(false);
          setClosing(false);
        }
      }}
    >
      <span className="undo-toast-msg">{lastMessageRef.current}</span>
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
        key={activeKey}
        className="undo-toast-bar"
        style={{ '--toast-duration': `${durationMs}ms` } as CSSProperties}
        aria-hidden="true"
      />
    </div>
  );
}
