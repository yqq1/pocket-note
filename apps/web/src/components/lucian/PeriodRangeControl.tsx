// Lucian UX/UI Prompt #047 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#047
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatCentsDisplay, type ExpenseExportRange } from '@pocket-note/shared';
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
  const segRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  const optRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevIdxRef = useRef(options.findIndex((o) => o.value === value));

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

  const placeKnob = useCallback(
    (dir: number) => {
      const seg = segRef.current;
      const knob = knobRef.current;
      const target = optRefs.current[activeIndex];
      if (!seg || !knob || !target) return;

      seg.classList.toggle('go-r', dir > 0);
      seg.classList.toggle('go-l', dir < 0);
      knob.style.setProperty('--l', `${target.offsetLeft}px`);
      knob.style.setProperty(
        '--r',
        `${seg.clientWidth - target.offsetLeft - target.offsetWidth}px`,
      );
    },
    [activeIndex],
  );

  useLayoutEffect(() => {
    const dir =
      prevIdxRef.current === activeIndex
        ? 0
        : activeIndex > prevIdxRef.current
          ? 1
          : -1;
    prevIdxRef.current = activeIndex;
    placeKnob(dir);
  }, [activeIndex, placeKnob]);

  useEffect(() => {
    const seg = segRef.current;
    if (!seg || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => placeKnob(0));
    ro.observe(seg);
    return () => ro.disconnect();
  }, [placeKnob]);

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
    optRefs.current[nextIdx]?.focus();
  };

  return (
    <div className="ux">
      <div ref={segRef} className="u047-seg" role="radiogroup" aria-label={ariaLabel}>
        <span ref={knobRef} className="u047-knob" aria-hidden="true" />
        {options.map((opt, i) => {
          const checked = opt.value === value;
          return (
            <button
              key={opt.value}
              ref={(el) => {
                optRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className="u047-opt"
              onClick={() => onChange(opt.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
            >
              {opt.label}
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
