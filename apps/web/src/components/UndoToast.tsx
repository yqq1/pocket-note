import { X } from 'lucide-react';

interface UndoToastProps {
  toastKey: string;
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  toastKey,
  message,
  onUndo,
  onDismiss,
}: UndoToastProps) {
  return (
    <div key={toastKey} className="undo-toast" role="status" aria-live="polite">
      <span className="undo-toast-msg">{message}</span>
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
      <span className="undo-toast-bar" aria-hidden="true" />
    </div>
  );
}
