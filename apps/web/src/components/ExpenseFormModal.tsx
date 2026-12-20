import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  formatCents,
  formatLocalDate,
  MAX_EXPENSE_AMOUNT_CENTS,
  MAX_EXPENSE_NOTE_LENGTH,
  type CreateExpenseInput,
  type Expense,
  type ExpenseCategory,
} from '@pocket-note/shared';
import {
  readLastExpenseCategorySync,
  writeLastExpenseCategorySync,
} from '../lib/storage';
import { AnimatedOverlay } from './AnimatedOverlay';
import { SlidingCategoryPills } from './lucian/SlidingCategoryPills';

export function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) {
    return cleaned.slice(0, 7);
  }
  const intPart = cleaned.slice(0, dotIdx).slice(0, 7);
  const fracPart = cleaned
    .slice(dotIdx + 1)
    .replace(/\./g, '')
    .slice(0, 2);
  return `${intPart}.${fracPart}`;
}

export function parseAmountToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const yuan = Number(match[1]);
  const frac = (match[2] ?? '').padEnd(2, '0');
  const fen = Number(frac);
  if (!Number.isSafeInteger(yuan) || !Number.isSafeInteger(fen)) return null;
  const total = yuan * 100 + fen;
  if (total < 1 || total > MAX_EXPENSE_AMOUNT_CENTS) return null;
  return total;
}

interface ExpenseFormModalProps {
  open: boolean;
  mobile: boolean;
  expense: Expense | null;
  defaultDate?: string;
  isOffline: boolean;
  onSave: (input: CreateExpenseInput, editingId: string | null) => Promise<void>;
  onDelete: (expense: Expense) => Promise<void>;
  onClose: () => void;
}

export function ExpenseFormModal({
  open,
  mobile,
  expense,
  defaultDate,
  isOffline,
  onSave,
  onDelete,
  onClose,
}: ExpenseFormModalProps) {
  const [amountRaw, setAmountRaw] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>(() =>
    readLastExpenseCategorySync(),
  );
  const [note, setNote] = useState('');
  const [spentDate, setSpentDate] = useState(defaultDate ?? formatLocalDate());
  const [formError, setFormError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const isEditing = Boolean(expense);

  useEffect(() => {
    if (!open) return;
    if (expense) {
      setAmountRaw(formatCents(expense.amountCents));
      setCategory(expense.category);
      setNote(expense.note);
      setSpentDate(expense.spentDate);
    } else {
      setAmountRaw('');
      setCategory(readLastExpenseCategorySync());
      setNote('');
      setSpentDate(defaultDate ?? formatLocalDate());
    }
    setFormError(null);
    setSubmitting(false);
  }, [open, expense, defaultDate]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      amountRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isOffline || submitting) return;

    const amountCents = parseAmountToCents(amountRaw);
    if (amountCents === null) {
      setFormError('请输入大于 0 且不超过 1,000,000.00 的金额');
      setShakeKey((n) => n + 1);
      amountRef.current?.focus();
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(spentDate)) {
      setFormError('请选择有效的消费日期');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await onSave(
        {
          amountCents,
          category,
          note: note.replace(/[\r\n]+/g, ' ').trim(),
          spentDate,
        },
        expense?.id ?? null,
      );
      if (!expense) {
        writeLastExpenseCategorySync(category);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!expense || isOffline || submitting) return;
    onClose();
    await onDelete(expense);
  };

  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      fabSheet={mobile && !isEditing}
      ariaLabelledBy="expense-modal-title"
    >
      <form className="modal-panel expense-modal-panel" onSubmit={(e) => void handleSubmit(e)}>
        <div className="modal-header">
          <h2 id="expense-modal-title" className="modal-title">
            {isEditing ? '编辑支出' : '记一笔'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="expense-form-body">
          <label className="expense-field">
            <span className="field-label">金额（元）</span>
            <div
              key={shakeKey > 0 ? `amt-${shakeKey}` : 'amt'}
              className={`expense-amount-wrap ${shakeKey > 0 ? 'is-shake' : ''}`}
            >
              <span className="expense-amount-symbol" aria-hidden="true">¥</span>
              <input
                ref={amountRef}
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                className="expense-amount-input tabular"
                value={amountRaw}
                disabled={isOffline}
                onChange={(e) => {
                  setAmountRaw(sanitizeAmountInput(e.target.value));
                  if (formError) setFormError(null);
                }}
              />
            </div>
          </label>

          <div className="expense-field">
            <span className="field-label">分类</span>
            <SlidingCategoryPills
              value={category}
              disabled={isOffline}
              ariaLabel="支出分类"
              onChange={setCategory}
            />
          </div>

          <label className="expense-field">
            <span className="field-label">简介</span>
            <input
              type="text"
              className="expense-text-input"
              maxLength={MAX_EXPENSE_NOTE_LENGTH}
              placeholder="一句话记下买了什么，如午饭、车费、药费"
              value={note}
              disabled={isOffline}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          <label className="expense-field">
            <span className="field-label">日期</span>
            <input
              type="date"
              className="expense-date-input tabular"
              value={spentDate}
              disabled={isOffline}
              onChange={(e) => {
                setSpentDate(e.target.value);
                if (formError) setFormError(null);
              }}
            />
          </label>

          {formError && (
            <p className="expense-form-error" role="alert">
              {formError}
            </p>
          )}
        </div>

        <div className="expense-modal-footer">
          {isEditing && (
            <button
              type="button"
              className="btn-ghost btn-danger-ghost"
              disabled={isOffline || submitting}
              onClick={() => void handleDelete()}
            >
              <Trash2 size={15} />
              删除
            </button>
          )}
          <div className="expense-modal-footer-end">
            <button type="button" className="btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isOffline || submitting}
            >
              {submitting ? '保存中...' : isEditing ? '保存修改' : '记一笔'}
            </button>
          </div>
        </div>
      </form>
    </AnimatedOverlay>
  );
}
