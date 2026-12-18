import { useState, type CSSProperties } from 'react';

export function StatNumber({ value }: { value?: number }) {
  const [roll, setRoll] = useState<{ from?: number; to?: number }>({ to: value });
  if (roll.to !== value) setRoll({ from: roll.to, to: value });
  const from = roll.from;

  if (value === undefined) return <span aria-hidden="true">—</span>;
  const digits = String(value);
  const old = from === undefined ? '' : String(from);
  return (
    <span className="stat-number" style={{ '--fit': `${150 / digits.length}cqi` } as CSSProperties}>
      <span className="stat-reading">{digits}</span>
      <span className="stat-digits" aria-hidden="true" data-down={from !== undefined && value < from}>
        {Array.from(digits, (digit, index) => {
          const place = digits.length - index;
          const before = old.at(-place);
          return (
            <span
              key={`${place}-${digit}`}
              className={before !== digit ? 'stat-roll' : undefined}
              data-before={before}
              style={{ animationDelay: `${Math.min(index, 5) * 26}ms` }}
            >
              {digit}
            </span>
          );
        })}
      </span>
    </span>
  );
}
