// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface CopyAiButtonProps {
  busy: boolean;
  copiedSignal: number;
  disabled?: boolean;
  label?: string;
  copiedLabel?: string;
  onClick: () => void;
}

export function CopyAiButton({
  busy,
  copiedSignal,
  disabled = false,
  label = '复制账单给 AI',
  copiedLabel = '已复制',
  onClick,
}: CopyAiButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastSignalRef = useRef(0);

  useEffect(() => {
    if (copiedSignal === 0 || copiedSignal === lastSignalRef.current) return;
    lastSignalRef.current = copiedSignal;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setCopied(false);
    const frame = requestAnimationFrame(() => {
      setCopied(true);
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1800);
    });
    return () => cancelAnimationFrame(frame);
  }, [copiedSignal]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className={`ux u008-wrap ${copied ? 'is-copied' : ''}`}>
      <button
        type="button"
        className="u008-action"
        disabled={disabled || busy}
        onClick={onClick}
      >
        {busy ? (
          <Loader2 size={15} className="spin" aria-hidden="true" />
        ) : (
          <span className="u008-icon" aria-hidden="true">
            <svg className="u008-cp" viewBox="0 0 24 24">
              <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
              <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
            </svg>
            <svg className="u008-ok" viewBox="0 0 24 24">
              <path d="M5.5 12.5l4.2 4.2L18.5 8" />
            </svg>
          </span>
        )}
        <span>{busy ? '正在整理账单...' : copied ? copiedLabel : label}</span>
      </button>
      <span className="u008-tip" role="status" aria-live="polite">
        {copied ? copiedLabel : ''}
      </span>
    </div>
  );
}
