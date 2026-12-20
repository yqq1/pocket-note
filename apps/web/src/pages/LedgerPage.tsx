import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  formatCentsDisplay,
  formatLocalDate,
  formatLocalMonth,
  getExpenseCategoryLabel,
  MAX_EXPENSE_NOTE_LENGTH,
  type CreateExpenseInput,
  type Expense,
  type ExpenseCategory,
} from '@pocket-note/shared';
import {
  parseAmountToCents,
  sanitizeAmountInput,
} from '../components/ExpenseFormModal';
import { LedgerEmptyState } from '../components/lucian/LedgerEmptyState';
import { RollingAmount } from '../components/lucian/RollingAmount';
import { SlidingCategoryPills } from '../components/lucian/SlidingCategoryPills';
import { groupExpensesByDay } from '../hooks/useExpenses';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import {
  readLastExpenseCategorySync,
  writeLastExpenseCategorySync,
} from '../lib/storage';
import '../styles/ledger.css';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function shiftMonth(month: string, delta: number): string {
  const [yStr, mStr] = month.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(month: string): string {
  const [yStr, mStr] = month.split('-');
  return `${Number(yStr)}年${Number(mStr)}月`;
}

function formatDayHeading(spentDate: string, today: string): string {
  const [yStr, mStr, dStr] = spentDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const todayYear = Number(today.slice(0, 4));
  const datePart =
    year === todayYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;

  if (spentDate === today) return `${datePart} 今天`;

  const [ty, tm, td] = today.split('-').map(Number);
  const todayUtc = Date.UTC(ty!, tm! - 1, td!);
  const targetUtc = Date.UTC(year, month - 1, day);
  if (todayUtc - targetUtc === 86_400_000) return `${datePart} 昨天`;

  const weekday = WEEKDAYS[new Date(targetUtc).getUTCDay()] ?? '';
  return `${datePart} ${weekday}`;
}

interface LedgerPageProps {
  mobile: boolean;
  expenses: Expense[];
  loading: boolean;
  isOffline: boolean;
  hasAppUpdate?: boolean;
  onOpenSettings: () => void;
  onOpenMobileCreate: () => void;
  onCreateExpense: (input: CreateExpenseInput) => Promise<Expense>;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expense: Expense) => Promise<void>;
}

export function LedgerPage({
  mobile,
  expenses,
  loading,
  isOffline,
  hasAppUpdate = false,
  onOpenSettings,
  onOpenMobileCreate,
  onCreateExpense,
  onEditExpense,
  onDeleteExpense,
}: LedgerPageProps) {
  const today = formatLocalDate();
  const currentMonth = formatLocalMonth();
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);

  // Desktop inline quick-add state (remembers last chosen category)
  const [quickAmount, setQuickAmount] = useState('');
  const [quickCategory, setQuickCategory] = useState<ExpenseCategory>(() =>
    readLastExpenseCategorySync(),
  );
  const [quickNote, setQuickNote] = useState('');
  const [quickDate, setQuickDate] = useState(today);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickShakeKey, setQuickShakeKey] = useState(0);
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [exitingIds, setExitingIds] = useState<Set<string>>(() => new Set());
  const exitTimersRef = useRef<Map<string, number>>(new Map());
  const quickAmountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const summary = useMemo(
    () => groupExpensesByDay(expenses, selectedMonth),
    [expenses, selectedMonth],
  );

  const isCurrentMonth = selectedMonth === currentMonth;
  const hasFutureExpense = useMemo(
    () => expenses.some((e) => e.spentDate.slice(0, 7) > selectedMonth),
    [expenses, selectedMonth],
  );
  const canGoNextMonth = selectedMonth < currentMonth || hasFutureExpense;

  const triggerRowDelete = useCallback(
    (item: Expense) => {
      if (isOffline) return;
      if (prefersReducedMotion()) {
        void onDeleteExpense(item);
        return;
      }
      if (exitingIds.has(item.id)) return;
      setExitingIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        return next;
      });
      const timer = window.setTimeout(() => {
        exitTimersRef.current.delete(item.id);
        setExitingIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        void onDeleteExpense(item);
      }, 360);
      exitTimersRef.current.set(item.id, timer);
    },
    [exitingIds, isOffline, onDeleteExpense],
  );

  const handleAddFirst = () => {
    if (isOffline) return;
    if (mobile) {
      onOpenMobileCreate();
    } else {
      quickAmountRef.current?.focus({ preventScroll: false });
    }
  };

  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isOffline || quickSubmitting) return;

    const amountCents = parseAmountToCents(quickAmount);
    if (amountCents === null) {
      setQuickError('请输入大于 0 且不超过 1,000,000.00 的金额');
      setQuickShakeKey((n) => n + 1);
      quickAmountRef.current?.focus();
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(quickDate)) {
      setQuickError('请选择有效的消费日期');
      return;
    }

    setQuickSubmitting(true);
    setQuickError(null);
    try {
      await onCreateExpense({
        amountCents,
        category: quickCategory,
        note: quickNote.replace(/[\r\n]+/g, ' ').trim(),
        spentDate: quickDate,
      });
      writeLastExpenseCategorySync(quickCategory);
      setQuickAmount('');
      setQuickNote('');
      const targetMonth = quickDate.slice(0, 7);
      if (targetMonth !== selectedMonth) {
        setSelectedMonth(targetMonth);
      }
      quickAmountRef.current?.focus();
    } catch (err) {
      // Keep user input intact so they can retry without retyping (C5)
      setQuickError(err instanceof Error ? err.message : '记账失败，请重试');
    } finally {
      setQuickSubmitting(false);
    }
  };

  return (
    <div className="ledger-scroll">
      <div className="ledger-inner">
        <header className="page-topbar">
          <h1 className="page-heading">记账</h1>
          <div className="topbar-tools">
            <button
              type="button"
              className="icon-btn mobile-only"
              aria-label={hasAppUpdate ? '设置（有可用界面更新）' : '设置'}
              onClick={onOpenSettings}
            >
              <Settings size={19} />
              {hasAppUpdate && <span className="icon-btn-dot" aria-hidden="true" />}
            </button>
          </div>
        </header>

        {/* Monthly Summary Card (intentionally minimal: month switcher + total + count only) */}
        <section className="ledger-summary-card" aria-label="本月支出概览">
          <div className="ledger-month-bar">
            <button
              type="button"
              className="icon-btn ledger-month-btn"
              aria-label="上个月"
              onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="ledger-month-label tabular">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              className="icon-btn ledger-month-btn"
              disabled={!canGoNextMonth}
              aria-label={canGoNextMonth ? '下个月' : '已到本月'}
              onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight size={18} />
            </button>
            {!isCurrentMonth && (
              <button
                type="button"
                className="ledger-today-chip"
                onClick={() => setSelectedMonth(currentMonth)}
              >
                本月
              </button>
            )}
          </div>

          <div className="ledger-total-row">
            <div>
              <div className="ledger-total-caption">
                {isCurrentMonth ? '本月支出' : `${Number(selectedMonth.slice(5))}月支出`}
              </div>
              <div className="ledger-total-amount tabular">
                <span className="ledger-total-symbol">¥</span>
                <RollingAmount cents={summary.totalCents} />
              </div>
            </div>
            <div className="ledger-total-count tabular">
              共 {summary.count} 笔
            </div>
          </div>
        </section>

        {/* Desktop inline quick-add bar */}
        <form
          className="composer-card ledger-quick-form desktop-only"
          onSubmit={(e) => void handleQuickSubmit(e)}
          aria-label="快速记一笔"
        >
          <div className="ledger-quick-row">
            <div
              key={quickShakeKey > 0 ? `qamt-${quickShakeKey}` : 'qamt'}
              className={`ledger-quick-amount ${quickShakeKey > 0 ? 'is-shake' : ''}`}
            >
              <span className="expense-amount-symbol" aria-hidden="true">¥</span>
              <input
                ref={quickAmountRef}
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                aria-label="支出金额"
                className="tabular"
                value={quickAmount}
                disabled={isOffline}
                onChange={(e) => {
                  setQuickAmount(sanitizeAmountInput(e.target.value));
                  if (quickError) setQuickError(null);
                }}
              />
            </div>

            <SlidingCategoryPills
              compact
              value={quickCategory}
              disabled={isOffline}
              ariaLabel="快速记账分类"
              onChange={setQuickCategory}
            />
          </div>

          <div className="ledger-quick-row">
            <input
              type="text"
              className="expense-text-input ledger-quick-note"
              maxLength={MAX_EXPENSE_NOTE_LENGTH}
              placeholder="一句话记下买了什么，如午饭牛肉面、地铁车费"
              aria-label="支出简介"
              value={quickNote}
              disabled={isOffline}
              onChange={(e) => setQuickNote(e.target.value)}
            />
            <input
              type="date"
              className="expense-date-input ledger-quick-date tabular"
              aria-label="消费日期"
              value={quickDate}
              disabled={isOffline}
              onChange={(e) => setQuickDate(e.target.value)}
            />
            <button
              type="submit"
              className="btn-primary ledger-quick-submit"
              disabled={isOffline || quickSubmitting}
            >
              {quickSubmitting ? '记录中' : '记一笔'}
            </button>
          </div>

          {quickError && (
            <p className="expense-form-error" role="alert">
              {quickError}
            </p>
          )}
        </form>

        {/* Daily Expenses List */}
        {loading && summary.days.length === 0 ? (
          <div className="ledger-loading" aria-label="正在加载账单">
            <div className="ledger-skeleton" />
            <div className="ledger-skeleton" />
            <div className="ledger-skeleton short" />
          </div>
        ) : summary.days.length === 0 ? (
          <LedgerEmptyState
            isCurrentMonth={isCurrentMonth}
            isOffline={isOffline}
            onAddFirst={handleAddFirst}
            onBackToCurrentMonth={() => setSelectedMonth(currentMonth)}
          />
        ) : (
          <div className="ledger-days" aria-label="每日的花费">
            {summary.days.map((group) => (
              <section key={group.spentDate} className="ledger-day-group">
                <header className="ledger-day-header">
                  <span className="ledger-day-title">
                    {formatDayHeading(group.spentDate, today)}
                  </span>
                  <span className="ledger-day-subtotal tabular">
                    ¥{formatCentsDisplay(group.subtotalCents)}
                  </span>
                </header>

                <ul className="ledger-day-list">
                  {group.items.map((item) => {
                    const label = getExpenseCategoryLabel(item.category);
                    const isGone = exitingIds.has(item.id);
                    return (
                      <li
                        key={item.id}
                        className={`ledger-row-wrap u470-row ${isGone ? 'is-gone' : ''}`}
                      >
                        <div>
                          <div className="ledger-row">
                            <button
                              type="button"
                              className="ledger-row-main"
                              onClick={() => onEditExpense(item)}
                              aria-label={`${label} ${item.note || ''} ¥${formatCentsDisplay(item.amountCents)}，点击编辑`}
                            >
                              <span className={`ledger-cat-tag cat-${item.category}`}>
                                {label}
                              </span>
                              <span className="ledger-row-note">
                                {item.note || label}
                              </span>
                              <span className="ledger-row-amount tabular">
                                ¥{formatCentsDisplay(item.amountCents)}
                              </span>
                            </button>

                            <div className="ledger-row-actions desktop-only">
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label="编辑支出"
                                disabled={isOffline}
                                onClick={() => onEditExpense(item)}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn danger u470-del-icon"
                                aria-label="删除支出"
                                disabled={isOffline}
                                onClick={() => triggerRowDelete(item)}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
