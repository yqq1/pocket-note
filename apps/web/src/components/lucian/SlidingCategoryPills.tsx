// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
import { useCallback } from 'react';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@pocket-note/shared';
import { useLiquidPillScrub } from '../../hooks/useLiquidPillScrub';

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
  const activeIndex = Math.max(
    0,
    EXPENSE_CATEGORIES.findIndex((c) => c.id === value),
  );

  const handleSelectIndex = useCallback(
    (index: number) => {
      const cat = EXPENSE_CATEGORIES[index];
      if (cat && cat.id !== value) {
        onChange(cat.id);
      }
    },
    [onChange, value],
  );

  const { containerRef, thumbRef, getItemRef, focusItem, containerHandlers } =
    useLiquidPillScrub({
      count: EXPENSE_CATEGORIES.length,
      activeIndex,
      disabled,
      onSelect: handleSelectIndex,
    });

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (disabled) return;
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
    focusItem(nextIdx);
  };

  return (
    <div
      ref={containerRef}
      className={`ux u039-tabs liquid-pill-track ${compact ? 'compact' : ''}`}
      role="radiogroup"
      aria-label={ariaLabel}
      {...containerHandlers}
    >
      <span
        ref={thumbRef}
        className="u039-pill liquid-pill-thumb"
        aria-hidden="true"
      />
      {EXPENSE_CATEGORIES.map((item, i) => {
        const checked = value === item.id;
        return (
          <button
            key={item.id}
            ref={getItemRef(i)}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="u039-tab liquid-pill-opt"
            disabled={disabled}
            onClick={() => handleSelectIndex(i)}
            onKeyDown={(e) => handleKeyDown(i, e)}
          >
            <span className="liquid-pill-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
