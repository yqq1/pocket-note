export type KeypadOperator = '+' | '-' | '×' | '÷';

export const DEFAULT_MAX_AMOUNT_CENTS = 100_000_000; // 1,000,000.00 CNY
const MAX_EXPRESSION_LENGTH = 36;
const OPERATOR_RE = /[+\-×÷]/;

export function isKeypadOperator(ch: string): ch is KeypadOperator {
  return ch === '+' || ch === '-' || ch === '×' || ch === '÷';
}

export function hasArithmeticOperator(expr: string): boolean {
  return OPERATOR_RE.test(expr);
}

function getLastOperand(expr: string): string {
  for (let i = expr.length - 1; i >= 0; i--) {
    if (isKeypadOperator(expr[i]!)) {
      return expr.slice(i + 1);
    }
  }
  return expr;
}

export function appendDigit(expr: string, digit: string): string {
  if (!/^[0-9]$/.test(digit)) return expr;
  if (expr.length >= MAX_EXPRESSION_LENGTH) return expr;

  const operand = getLastOperand(expr);
  const dotIdx = operand.indexOf('.');
  if (dotIdx >= 0) {
    // At most 2 decimal places per operand
    if (operand.length - dotIdx - 1 >= 2) return expr;
    return expr + digit;
  }

  // Replace standalone leading 0 unless typing another 0 (ignore redundant 00)
  if (operand === '0') {
    if (digit === '0') return expr;
    return expr.slice(0, -1) + digit;
  }

  // Cap integer part at 7 digits per operand (up to 1,000,000)
  if (operand.length >= 7) return expr;
  return expr + digit;
}

export function appendDecimal(expr: string): string {
  if (expr.length >= MAX_EXPRESSION_LENGTH) return expr;
  const operand = getLastOperand(expr);
  if (operand.includes('.')) return expr;
  if (operand === '') {
    return expr + '0.';
  }
  return expr + '.';
}

export function appendOperator(expr: string, op: KeypadOperator): string {
  if (!expr) return expr;
  const last = expr[expr.length - 1]!;
  if (isKeypadOperator(last)) {
    return expr.slice(0, -1) + op;
  }
  if (expr.length >= MAX_EXPRESSION_LENGTH) return expr;
  if (last === '.') {
    return expr.slice(0, -1) + op;
  }
  return expr + op;
}

export function backspaceExpression(expr: string): string {
  if (!expr) return '';
  return expr.slice(0, -1);
}

export function formatCentsForKeypad(cents: number): string {
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  if (frac === 0) return String(whole);
  if (frac % 10 === 0) return `${whole}.${Math.floor(frac / 10)}`;
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export interface ExpressionEvalResult {
  cents: number | null;
  formatted: string | null;
  error: string | null;
}

/**
 * Evaluates a positive-term arithmetic expression with standard precedence
 * (× and ÷ before + and -). Never uses eval().
 */
export function evaluateExpenseExpression(
  rawExpr: string,
  maxAmountCents = DEFAULT_MAX_AMOUNT_CENTS,
): ExpressionEvalResult {
  let expr = rawExpr.trim();
  if (!expr) {
    return { cents: null, formatted: null, error: '请输入支出金额' };
  }

  // Allow evaluating when user pressed an operator and immediately hit "="
  while (expr.length > 0 && (isKeypadOperator(expr[expr.length - 1]!) || expr[expr.length - 1] === '.')) {
    expr = expr.slice(0, -1);
  }
  if (!expr) {
    return { cents: null, formatted: null, error: '请输入支出金额' };
  }

  const numbers: number[] = [];
  const ops: KeypadOperator[] = [];
  let i = 0;

  while (i < expr.length) {
    let start = i;
    while (i < expr.length && !isKeypadOperator(expr[i]!)) {
      i++;
    }
    const token = expr.slice(start, i);
    if (!/^\d+(?:\.\d{1,2})?$/.test(token)) {
      return { cents: null, formatted: null, error: '算式格式无效' };
    }
    const num = Number(token);
    if (!Number.isFinite(num)) {
      return { cents: null, formatted: null, error: '金额超出范围' };
    }
    numbers.push(num);

    if (i < expr.length) {
      const op = expr[i]!;
      if (!isKeypadOperator(op)) {
        return { cents: null, formatted: null, error: '算式格式无效' };
      }
      ops.push(op);
      i++;
    }
  }

  if (numbers.length === 0 || numbers.length !== ops.length + 1) {
    return { cents: null, formatted: null, error: '算式格式无效' };
  }

  // First pass: resolve × and ÷ left-to-right
  const reducedNums: number[] = [numbers[0]!];
  const reducedOps: Array<'+' | '-'> = [];

  for (let idx = 0; idx < ops.length; idx++) {
    const op = ops[idx]!;
    const rhs = numbers[idx + 1]!;
    if (op === '×') {
      reducedNums[reducedNums.length - 1] = reducedNums[reducedNums.length - 1]! * rhs;
    } else if (op === '÷') {
      if (rhs === 0) {
        return { cents: null, formatted: null, error: '除数不能为 0' };
      }
      reducedNums[reducedNums.length - 1] = reducedNums[reducedNums.length - 1]! / rhs;
    } else {
      reducedOps.push(op);
      reducedNums.push(rhs);
    }
  }

  // Second pass: resolve + and - left-to-right
  let result = reducedNums[0]!;
  for (let idx = 0; idx < reducedOps.length; idx++) {
    const op = reducedOps[idx]!;
    const rhs = reducedNums[idx + 1]!;
    result = op === '+' ? result + rhs : result - rhs;
  }

  if (!Number.isFinite(result)) {
    return { cents: null, formatted: null, error: '金额超出范围' };
  }

  const cents = Math.round(result * 100);
  if (cents < 1 || cents > maxAmountCents) {
    return {
      cents: null,
      formatted: null,
      error: '金额需大于 0 且不超过 1,000,000.00',
    };
  }

  return {
    cents,
    formatted: formatCentsForKeypad(cents),
    error: null,
  };
}
