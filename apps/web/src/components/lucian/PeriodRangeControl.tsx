// Lucian UX/UI Prompt #047 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#047
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatCentsDisplay, type ExpenseExportRange } from '@pocket-note/shared';
import { useLiquidPillScrub } from '../../hooks/useLiquidPillScrub';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';

export interface PeriodOption {
  value: ExpenseExportRange;
  label: string;
  count: number;
  totalCents: number;
}

interface PeriodRangeControlProps {
  options: PeriodOption[];
  value: ExpenseExportRange;
  onChange: (next: ExpenseExportRange) => void;
  ariaLabel?: string;
}

export function PeriodRangeControl({
  options,
  value,
  onChange,
  ariaLabel = '账单导出范围',
}: PeriodRangeControlProps) {
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const activeOption = options[activeIndex] ?? options[0]!;

  // Smoothly count totalCents & count between range switches (#047)
  const [shownCents, setShownCents] = useState(activeOption.totalCents);
  const [shownCount, setShownCount] = useState(activeOption.count);
  const shownRef = useRef({ cents: activeOption.totalCents, count: activeOption.count });
  const rafRef = useRef(0);

  const handleSelectIndex = useCallback(
    (index: number) => {
      const next = options[index];
      if (next && next.value !== value) {
        onChange(next.value);
      }
    },
    [onChange, options, value],
  );

  const { containerRef, thumbRef, getItemRef, focusItem, containerHandlers } =
    useLiquidPillScrub({
      count: options.length,
      activeIndex,
      onSelect: handleSelectIndex,
    });

  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    const toCents = activeOption.totalCents;
    const toCount = activeOption.count;
    const fromCents = shownRef.current.cents;
    const fromCount = shownRef.current.count;

    if (
      prefersReducedMotion() ||
      (fromCents === toCents && fromCount === toCount)
    ) {
      shownRef.current = { cents: toCents, count: toCount };
      setShownCents(toCents);
      setShownCount(toCount);
      return;
    }

    const dur = 520;
    let t0 = 0;
    const step = (now: number) => {
      if (!t0) t0 = now;
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      const nextCents = Math.round(fromCents + (toCents - fromCents) * e);
      const nextCount = Math.round(fromCount + (toCount - fromCount) * e);
      shownRef.current = { cents: nextCents, count: nextCount };
      setShownCents(nextCents);
      setShownCount(nextCount);
      if (k < 1) {
        rafRef.current = requestAnimationFrame(step);
      }
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [activeOption.totalCents, activeOption.count]);

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    const nextIdx = (index + delta + options.length) % options.length;
    const next = options[nextIdx];
    if (!next) return;
    onChange(next.value);
    focusItem(nextIdx);
  };

  return (
    <div className="ux">
      <div
        ref={containerRef}
        className="u047-seg liquid-pill-track"
        role="radiogroup"
        aria-label={ariaLabel}
        {...containerHandlers}
      >
        <span
          ref={thumbRef}
          className="u047-knob liquid-pill-thumb"
          aria-hidden="true"
        />
        {options.map((opt, i) => {
          const checked = opt.value === value;
          return (
            <button
              key={opt.value}
              ref={getItemRef(i)}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className="u047-opt liquid-pill-opt"
              onClick={() => handleSelectIndex(i)}
              onKeyDown={(e) => handleKeyDown(i, e)}
            >
              <span className="liquid-pill-label">{opt.label}</span>
            </button>
          );
        })}
      </div>

      <div className="u047-preview" aria-live="polite">
        <span className="u047-preview-total tabular">
          ¥{formatCentsDisplay(shownCents)}
        </span>
        <span className="u047-preview-meta tabular">
          {activeOption.count === 0 ? '暂无支出记录' : `本地预览共 ${shownCount} 笔`}
        </span>
      </div>
    </div>
  );
}
