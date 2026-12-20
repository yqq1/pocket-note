// Lucian UX/UI Prompt #440 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#440
import { ArrowLeft, Plus } from 'lucide-react';

interface LedgerEmptyStateProps {
  isCurrentMonth: boolean;
  isOffline: boolean;
  onAddFirst: () => void;
  onBackToCurrentMonth: () => void;
}

export function LedgerEmptyState({
  isCurrentMonth,
  isOffline,
  onAddFirst,
  onBackToCurrentMonth,
}: LedgerEmptyStateProps) {
  return (
    <div className="ux u440">
      <svg className="u440-il" viewBox="0 0 160 120" aria-hidden="true">
        <ellipse className="sh" cx="80" cy="116" rx="48" ry="5" />
        <path
          className="sp"
          d="M138 22l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z"
        />
        <path
          className="sp"
          d="M20 40l1.4 3.4 3.4 1.4-3.4 1.4-1.4 3.4-1.4-3.4-3.4-1.4 3.4-1.4z"
        />
        <path
          className="sp"
          d="M128 70l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"
        />
        <g className="fol">
          <path
            className="bk"
            d="M28 34a8 8 0 0 1 8-8h22a6 6 0 0 1 4.6 2.2l4.6 5.8H124a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"
          />
          <g className="doc">
            <rect className="p" x="52" y="34" width="56" height="44" rx="6" />
            <rect className="hd" x="60" y="42" width="18" height="4.5" rx="2.25" />
            <rect className="ln" x="60" y="52" width="40" height="3.5" rx="1.75" />
            <rect className="ln" x="60" y="60" width="30" height="3.5" rx="1.75" />
          </g>
          <path
            className="fr"
            d="M22 56a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8.6l-4.4 44a8 8 0 0 1-8 7.4H34.4a8 8 0 0 1-8-7.4z"
          />
          <path
            className="fh"
            d="M30 48h100a8 8 0 0 1 8 8.6l-.3 3H22.1l-.1-3.6A8 8 0 0 1 30 48z"
          />
        </g>
      </svg>

      <p className="u440-title">
        {isCurrentMonth ? '本月还没有支出记录' : '这个月还没有支出记录'}
      </p>

      {isCurrentMonth ? (
        <button
          type="button"
          className="u440-go"
          disabled={isOffline}
          onClick={onAddFirst}
        >
          <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
          <span>{isOffline ? '离线只读' : '记第一笔'}</span>
        </button>
      ) : (
        <button
          type="button"
          className="u440-go u440-go-secondary"
          onClick={onBackToCurrentMonth}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span>回到本月</span>
        </button>
      )}
    </div>
  );
}
