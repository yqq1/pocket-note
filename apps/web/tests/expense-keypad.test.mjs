import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendDecimal,
  appendDigit,
  appendOperator,
  backspaceExpression,
  evaluateExpenseExpression,
  formatCentsForKeypad,
  hasArithmeticOperator,
} from '../src/lib/expense-keypad.ts';

test('digit and decimal entry enforces leading zero and 2-decimal precision', () => {
  let expr = '';
  expr = appendDigit(expr, '0');
  expr = appendDigit(expr, '0');
  assert.equal(expr, '0');
  expr = appendDigit(expr, '5');
  assert.equal(expr, '5');
  expr = appendDecimal(expr);
  expr = appendDecimal(expr);
  assert.equal(expr, '5.');
  expr = appendDigit(expr, '2');
  expr = appendDigit(expr, '8');
  expr = appendDigit(expr, '9');
  assert.equal(expr, '5.28');
});

test('decimal at empty or right after operator inserts leading 0.', () => {
  assert.equal(appendDecimal(''), '0.');
  assert.equal(appendDecimal('12+'), '12+0.');
});

test('operator replaces trailing operator and strips trailing decimal', () => {
  assert.equal(appendOperator('', '+'), '');
  assert.equal(appendOperator('18.', '+'), '18+');
  assert.equal(appendOperator('18+', '×'), '18×');
  assert.equal(backspaceExpression('18×'), '18');
});

test('expression evaluation respects × ÷ precedence over + -', () => {
  assert.equal(hasArithmeticOperator('28.5'), false);
  assert.equal(hasArithmeticOperator('10+5×2'), true);

  const r1 = evaluateExpenseExpression('10+5×2');
  assert.deepEqual(r1, { cents: 2000, formatted: '20', error: null });

  const r2 = evaluateExpenseExpression('30-9÷2');
  assert.deepEqual(r2, { cents: 2550, formatted: '25.5', error: null });

  const r3 = evaluateExpenseExpression('100÷3');
  assert.deepEqual(r3, { cents: 3333, formatted: '33.33', error: null });

  // Trailing operator is trimmed gracefully when pressing =
  const r4 = evaluateExpenseExpression('18.5+');
  assert.deepEqual(r4, { cents: 1850, formatted: '18.5', error: null });
});

test('expression evaluation rejects zero, negative, divide-by-zero, and overflow', () => {
  assert.equal(evaluateExpenseExpression('10÷0').error, '除数不能为 0');
  assert.equal(evaluateExpenseExpression('5-10').cents, null);
  assert.equal(evaluateExpenseExpression('0').cents, null);
  assert.equal(evaluateExpenseExpression('2000000').cents, null);
  assert.equal(formatCentsForKeypad(1800), '18');
  assert.equal(formatCentsForKeypad(1850), '18.5');
  assert.equal(formatCentsForKeypad(1805), '18.05');
});
