// Lucian UX/UI Prompt #480 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#480
// Lucian UX/UI Prompt #035 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#035
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Delete, PenLine, Trash2, X } from 'lucide-react';
import {
  formatCents,
  formatCentsDisplay,
  formatLocalDate,
  MAX_EXPENSE_AMOUNT_CENTS,
  MAX_EXPENSE_NOTE_LENGTH,
  type CreateExpenseInput,
  type Expense,
  type ExpenseCategory,
} from '@pocket-note/shared';
import {
  appendDecimal,
  appendDigit,
  appendOperator,
  backspaceExpression,
  evaluateExpenseExpression,
  formatCentsForKeypad,
  hasArithmeticOperator,
  type KeypadOperator,
} from '../lib/expense-keypad';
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
  isOffline: boolean;
  onSave: (input: CreateExpenseInput, editingId: string | null) => Promise<void>;
  onDelete: (expense: Expense) => Promise<void>;
  onClose: () => void;
}

const KEY_TO_OP: Record<string, KeypadOperator> = {
  '+': '+',
  '-': '-',
  '*': '×',
  x: '×',
  X: '×',
  '/': '÷',
};

export function ExpenseFormModal({
  open,
  mobile,
  expense,
  isOffline,
  onSave,
  onDelete,
  onClose,
}: ExpenseFormModalProps) {
  const [expression, setExpression] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>(() =>
    readLastExpenseCategorySync(),
  );
  const [note, setNote] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [downKey, setDownKey] = useState<string | null>(null);

  const noteInputRef = useRef<HTMLInputElement>(null);
  const downTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const prevDisplayRef = useRef<string>('0.00');
  const displaySeqRef = useRef(0);

  const isEditing = Boolean(expense);
  const isReadOnlyDetail = isEditing && isOffline;

  useEffect(() => {
    if (!open) {
      setNoteFocused(false);
      return;
    }
    if (expense) {
      const initExpr = formatCentsForKeypad(expense.amountCents);
      setExpression(initExpr);
      prevDisplayRef.current = initExpr;
      setCategory(expense.category);
      setNote(expense.note);
    } else {
      setExpression('');
      prevDisplayRef.current = '0.00';
      setCategory(readLastExpenseCategorySync());
      setNote('');
    }
    setNoteFocused(false);
    setFormError(null);
    setSavedNotice(null);
    setSubmitting(false);
  }, [open, expense]);

  useEffect(() => {
    return () => {
      if (downTimerRef.current !== null) window.clearTimeout(downTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const triggerKeyPress = useCallback((keyId: string) => {
    setDownKey(keyId);
    if (downTimerRef.current !== null) window.clearTimeout(downTimerRef.current);
    downTimerRef.current = window.setTimeout(() => {
      downTimerRef.current = null;
      setDownKey((cur) => (cur === keyId ? null : cur));
    }, 140);
  }, []);

  const triggerShake = useCallback((message: string) => {
    setFormError(message);
    setShakeKey((n) => n + 1);
  }, []);

  const hasOp = hasArithmeticOperator(expression);
  const evalResult = useMemo(
    () => (expression ? evaluateExpenseExpression(expression, MAX_EXPENSE_AMOUNT_CENTS) : null),
    [expression],
  );

  const displayText = isReadOnlyDetail && expense
    ? formatCents(expense.amountCents)
    : expression || '0.00';

  const displayChars = useMemo(() => {
    const prev = prevDisplayRef.current;
    const seq = ++displaySeqRef.current;
    const chars = Array.from(displayText).map((ch, idx) => {
      const offset = displayText.length - prev.length;
      const changed =
        !isReadOnlyDetail &&
        expression.length > 0 &&
        prev[idx - offset] !== ch;
      return {
        ch,
        key: changed ? `${idx}-${ch}-${seq}` : `${idx}-${ch}`,
        isNew: changed,
        isPunct: ch === '.' || ch === '+' || ch === '-' || ch === '×' || ch === '÷',
      };
    });
    prevDisplayRef.current = displayText;
    return chars;
  }, [displayText, expression.length, isReadOnlyDetail]);

  const handleDigit = useCallback((digit: string) => {
    if (isReadOnlyDetail || submitting) return;
    setFormError(null);
    setExpression((prev) => appendDigit(prev, digit));
  }, [isReadOnlyDetail, submitting]);

  const handleDecimal = useCallback(() => {
    if (isReadOnlyDetail || submitting) return;
    setFormError(null);
    setExpression((prev) => appendDecimal(prev));
  }, [isReadOnlyDetail, submitting]);

  const handleOperator = useCallback((op: KeypadOperator) => {
    if (isReadOnlyDetail || submitting) return;
    setFormError(null);
    setExpression((prev) => appendOperator(prev, op));
  }, [isReadOnlyDetail, submitting]);

  const handleBackspace = useCallback(() => {
    if (isReadOnlyDetail || submitting) return;
    setFormError(null);
    setExpression((prev) => backspaceExpression(prev));
  }, [isReadOnlyDetail, submitting]);

  const handleEvaluate = useCallback(() => {
    if (isReadOnlyDetail || submitting) return;
    const res = evaluateExpenseExpression(expression, MAX_EXPENSE_AMOUNT_CENTS);
    if (res.formatted === null || res.cents === null) {
      triggerShake(res.error ?? '金额需大于 0 且不超过 1,000,000.00');
      return;
    }
    setFormError(null);
    setExpression(res.formatted);
  }, [expression, isReadOnlyDetail, submitting, triggerShake]);

  const submitExpense = useCallback(
    async (keepOpen: boolean) => {
      if (isOffline || submitting) return;
      const res = evaluateExpenseExpression(expression, MAX_EXPENSE_AMOUNT_CENTS);
      if (res.cents === null) {
        triggerShake(res.error ?? '请输入大于 0 且不超过 1,000,000.00 的金额');
        return;
      }

      setSubmitting(true);
      setFormError(null);
      try {
        await onSave(
          {
            amountCents: res.cents,
            category,
            note: note.replace(/[\r\n]+/g, ' ').trim(),
            spentDate: expense ? expense.spentDate : formatLocalDate(),
          },
          expense?.id ?? null,
        );
        if (!expense) {
          writeLastExpenseCategorySync(category);
        }
        if (keepOpen && !expense) {
          setExpression('');
          prevDisplayRef.current = '0.00';
          setNote('');
          setNoteFocused(false);
          noteInputRef.current?.blur();
          setSavedNotice(`已记一笔 ¥${formatCentsDisplay(res.cents)}`);
          if (noticeTimerRef.current !== null) {
            window.clearTimeout(noticeTimerRef.current);
          }
          noticeTimerRef.current = window.setTimeout(() => {
            noticeTimerRef.current = null;
            setSavedNotice(null);
          }, 1800);
        } else {
          onClose();
        }
      } catch (err) {
        setFormError(err instanceof Error ? err.message : '保存失败，请重试');
      } finally {
        setSubmitting(false);
      }
    },
    [category, expense, expression, isOffline, note, onClose, onSave, submitting, triggerShake],
  );

  const handlePrimaryAction = useCallback(() => {
    if (submitting) return;
    if (hasOp) {
      handleEvaluate();
      return;
    }
    if (!expression) {
      onClose();
      return;
    }
    void submitExpense(false);
  }, [expression, handleEvaluate, hasOp, onClose, submitExpense, submitting]);

  const handleDelete = useCallback(async () => {
    if (!expense || isOffline || submitting) return;
    onClose();
    await onDelete(expense);
  }, [expense, isOffline, onClose, onDelete, submitting]);

  // Allow physical keyboard entry on desktop when not typing in the note box
  useEffect(() => {
    if (!open || isReadOnlyDetail || noteFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (document.activeElement === noteInputRef.current) return;

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        triggerKeyPress(e.key);
        handleDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        triggerKeyPress('.');
        handleDecimal();
      } else if (KEY_TO_OP[e.key]) {
        const op = KEY_TO_OP[e.key]!;
        e.preventDefault();
        triggerKeyPress(op);
        handleOperator(op);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        triggerKeyPress('del');
        handleBackspace();
      } else if (e.key === '=' || e.key === 'Enter') {
        e.preventDefault();
        triggerKeyPress('primary');
        if (e.key === '=' && hasOp) {
          handleEvaluate();
        } else {
          handlePrimaryAction();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    isReadOnlyDetail,
    noteFocused,
    hasOp,
    handleDigit,
    handleDecimal,
    handleOperator,
    handleBackspace,
    handleEvaluate,
    handlePrimaryAction,
    triggerKeyPress,
  ]);

  const primaryLabel = hasOp
    ? '='
    : !expression
      ? '取消'
      : submitting
        ? '保存中'
        : isEditing
          ? '保存'
          : '完成';

  const primaryTone = hasOp
    ? 'is-eval'
    : !expression
      ? 'is-cancel'
      : 'is-confirm';

  const isEmptyAmount = !isReadOnlyDetail && expression.length === 0;

  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      fabSheet={mobile && !isEditing}
      ariaLabelledBy="expense-modal-title"
    >
      <div className={`ux modal-panel expense-keypad-panel ${noteFocused ? 'is-note-focused' : ''}`}>
        <div className="expense-sheet-top">
          <h2 id="expense-modal-title" className="expense-sr-only">
            {isReadOnlyDetail ? '支出详情' : isEditing ? '编辑支出' : '记一笔'}
          </h2>
          <SlidingCategoryPills
            compact
            value={category}
            disabled={isOffline}
            ariaLabel="支出分类"
            onChange={setCategory}
          />
          {(!mobile || isReadOnlyDetail) && (
            <button
              type="button"
              className="icon-btn expense-sheet-close"
              aria-label="关闭"
              onClick={onClose}
            >
              <X size={17} />
            </button>
          )}
        </div>

        <div
          key={shakeKey > 0 ? `disp-${shakeKey}` : 'disp'}
          className={`expense-sheet-display ${shakeKey > 0 ? 'is-shake' : ''}`}
        >
          <label
            className={`expense-note-slot ${isReadOnlyDetail ? 'is-readonly' : ''}`}
          >
            <PenLine size={15} className="expense-note-icon" aria-hidden="true" />
            <input
              ref={noteInputRef}
              type="text"
              className="expense-sheet-note-input"
              maxLength={MAX_EXPENSE_NOTE_LENGTH}
              aria-label="支出简介"
              value={note}
              readOnly={isReadOnlyDetail}
              disabled={isOffline && !isReadOnlyDetail}
              enterKeyHint="done"
              onFocus={() => setNoteFocused(true)}
              onBlur={() => setNoteFocused(false)}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  noteInputRef.current?.blur();
                }
              }}
            />
            {noteFocused && !isReadOnlyDetail && (
              <button
                type="button"
                className="icon-btn expense-return-pad-btn"
                aria-label="切回数字键盘"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  noteInputRef.current?.blur();
                }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  noteInputRef.current?.blur();
                }}
              >
                <Calculator size={16} />
              </button>
            )}
          </label>

          <button
            type="button"
            className={`expense-sheet-amount-btn ${isEmptyAmount ? 'is-empty' : ''}`}
            aria-label={`当前金额 ${displayText}`}
            onPointerDown={(e) => {
              if (noteFocused) {
                e.preventDefault();
                noteInputRef.current?.blur();
              }
            }}
          >
            {hasOp && evalResult?.formatted && (
              <span className="expense-expr-preview tabular">
                = {evalResult.formatted}
              </span>
            )}
            <span className="u035-num expense-sheet-amount tabular">
              {displayChars.map((item) => (
                <span
                  key={item.key}
                  className={`${item.isNew ? 'new' : ''} ${item.isPunct ? 'c' : ''}`}
                >
                  {item.ch}
                </span>
              ))}
            </span>
          </button>
        </div>

        {(formError || savedNotice) && (
          <div className="expense-sheet-feedback">
            {formError ? (
              <p className="expense-form-error" role="alert">
                {formError}
              </p>
            ) : (
              <p className="expense-saved-notice" role="status">
                {savedNotice}
              </p>
            )}
          </div>
        )}

        {isReadOnlyDetail ? (
          <div className="expense-readonly-footer">
            <button type="button" className="btn-secondary btn-full" onClick={onClose}>
              关闭
            </button>
          </div>
        ) : (
          <div
            className={`expense-keypad-collapse ${noteFocused ? 'is-collapsed' : ''}`}
            aria-hidden={noteFocused}
            inert={noteFocused || undefined}
          >
            <div className="expense-keypad-inner">
              <div className="expense-keypad-grid" role="group" aria-label="支出数字键盘">
                {(['1', '2', '3'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`u480-key expense-key ${downKey === d ? 'is-down' : ''}`}
                    disabled={submitting}
                    onPointerDown={() => triggerKeyPress(d)}
                    onClick={() => handleDigit(d)}
                  >
                    <span>{d}</span>
                  </button>
                ))}

                <button
                  type="button"
                  className={`u480-key expense-key expense-key-fn ${downKey === 'del' ? 'is-down' : ''}`}
                  aria-label="退格"
                  disabled={submitting}
                  onPointerDown={() => triggerKeyPress('del')}
                  onClick={handleBackspace}
                >
                  <span>
                    <Delete size={20} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                </button>

                {(['4', '5', '6'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`u480-key expense-key ${downKey === d ? 'is-down' : ''}`}
                    disabled={submitting}
                    onPointerDown={() => triggerKeyPress(d)}
                    onClick={() => handleDigit(d)}
                  >
                    <span>{d}</span>
                  </button>
                ))}

                <div className="expense-op-cluster" role="group" aria-label="四则运算">
                  {(['+', '-', '×', '÷'] as const).map((op) => (
                    <button
                      key={op}
                      type="button"
                      className={`u480-key expense-op-key ${downKey === op ? 'is-down' : ''}`}
                      aria-label={
                        op === '+'
                          ? '加'
                          : op === '-'
                            ? '减'
                            : op === '×'
                              ? '乘'
                              : '除'
                      }
                      disabled={submitting}
                      onPointerDown={() => triggerKeyPress(op)}
                      onClick={() => handleOperator(op)}
                    >
                      <span>{op}</span>
                    </button>
                  ))}
                </div>

                {(['7', '8', '9'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`u480-key expense-key ${downKey === d ? 'is-down' : ''}`}
                    disabled={submitting}
                    onPointerDown={() => triggerKeyPress(d)}
                    onClick={() => handleDigit(d)}
                  >
                    <span>{d}</span>
                  </button>
                ))}

                {isEditing ? (
                  <button
                    type="button"
                    className={`u480-key expense-key expense-key-danger ${downKey === 'remove' ? 'is-down' : ''}`}
                    disabled={isOffline || submitting}
                    onPointerDown={() => triggerKeyPress('remove')}
                    onClick={() => void handleDelete()}
                  >
                    <span className="expense-key-icon-label">
                      <Trash2 size={15} aria-hidden="true" />
                      删除
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`u480-key expense-key expense-key-fn ${downKey === 'again' ? 'is-down' : ''}`}
                    disabled={isOffline || submitting}
                    onPointerDown={() => triggerKeyPress('again')}
                    onClick={() => void submitExpense(true)}
                  >
                    <span>再记</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`u480-key expense-key ${downKey === '0' ? 'is-down' : ''}`}
                  disabled={submitting}
                  onPointerDown={() => triggerKeyPress('0')}
                  onClick={() => handleDigit('0')}
                >
                  <span>0</span>
                </button>

                <button
                  type="button"
                  className={`u480-key expense-key ${downKey === '.' ? 'is-down' : ''}`}
                  aria-label="小数点"
                  disabled={submitting}
                  onPointerDown={() => triggerKeyPress('.')}
                  onClick={handleDecimal}
                >
                  <span>.</span>
                </button>

                <button
                  type="button"
                  className={`u480-key expense-key expense-key-primary ${primaryTone} ${downKey === 'primary' ? 'is-down' : ''}`}
                  disabled={submitting || (isOffline && Boolean(expression) && !hasOp)}
                  onPointerDown={() => triggerKeyPress('primary')}
                  onClick={handlePrimaryAction}
                >
                  <span>{primaryLabel}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AnimatedOverlay>
  );
}
