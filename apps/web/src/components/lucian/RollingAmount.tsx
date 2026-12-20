// Lucian UX/UI Prompt #035 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#035
import { useEffect, useRef } from 'react';
import { formatCentsDisplay } from '@pocket-note/shared';

interface RollingAmountProps {
  cents: number;
  className?: string;
}

export function RollingAmount({ cents, className = '' }: RollingAmountProps) {
  const display = formatCentsDisplay(cents);
  const prevRef = useRef<string>(display);
  const versionRef = useRef(0);

  const prev = prevRef.current;
  const changed = prev !== display;
  if (changed) {
    versionRef.current += 1;
  }

  useEffect(() => {
    prevRef.current = display;
  }, [display]);

  const chars = Array.from(display);
  const offset = chars.length - prev.length;

  return (
    <span className={`ux u035-num ${className}`} aria-label={`${display} 元`}>
      {chars.map((ch, i) => {
        const isComma = ch === ',';
        const isPunct = isComma || ch === '.';
        const isNew = changed && !isPunct && prev[i - offset] !== ch;
        const key = `${chars.length - i}-${isNew ? versionRef.current : 's'}`;
        return (
          <span
            key={key}
            aria-hidden="true"
            className={`${isComma ? 'c' : ''} ${isNew ? 'new' : ''}`.trim() || undefined}
          >
            {ch}
          </span>
        );
      })}
    </span>
  );
}
