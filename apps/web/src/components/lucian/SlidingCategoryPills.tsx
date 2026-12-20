// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@pocket-note/shared';

interface SlidingCategoryPillsProps {
  value: ExpenseCategory;
  onChange: (next: ExpenseCategory) => void;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}

export function SlidingCategoryPills({
  value,
  onChange,
  disabled = false,
  compact = false,
  ariaLabel = '支出分类',
}: SlidingCategoryPillsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMeasuredRef = useRef(false);

  const movePill = useCallback(
    (animate: boolean) => {
      const idx = EXPENSE_CATEGORIES.findIndex((c) => c.id === value);
      const target = btnRefs.current[idx >= 0 ? idx : 0];
      const pill = pillRef.current;
      if (!target || !pill) return;

      if (!animate) pill.style.transition = 'none';
      pill.style.setProperty('--x', `${target.offsetLeft}px`);
      pill.style.setProperty('--w', `${target.offsetWidth}px`);
      if (!animate) {
        void pill.offsetWidth;
        pill.style.transition = '';
      }
    },
    [value],
  );

  useLayoutEffect(() => {
    movePill(hasMeasuredRef.current);
    hasMeasuredRef.current = true;
  }, [movePill]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => movePill(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [movePill]);

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    const nextIdx =
      (index + delta + EXPENSE_CATEGORIES.length) % EXPENSE_CATEGORIES.length;
    const nextCat = EXPENSE_CATEGORIES[nextIdx];
    if (!nextCat) return;
    onChange(nextCat.id);
    btnRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      ref={containerRef}
      className={`ux u039-tabs ${compact ? 'compact' : ''}`}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      <span ref={pillRef} className="u039-pill" aria-hidden="true" />
      {EXPENSE_CATEGORIES.map((item, i) => {
        const checked = value === item.id;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="u039-tab"
            disabled={disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(i, e)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
