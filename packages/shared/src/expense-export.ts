import { EXPENSE_CATEGORIES, type ExpenseExportRange } from './constants.js';
import type {
  Expense,
  ExpenseExportCategorySummary,
  ExpenseExportMonthSummary,
  ExpenseExportPayload,
} from './types.js';

const CATEGORY_LABELS = new Map<string, string>(
  EXPENSE_CATEGORIES.map((c) => [c.id, c.label]),
);

const RANGE_LABELS: Record<ExpenseExportRange, string> = {
  this_month: '本月',
  last_month: '上月',
  last_3_months: '近 3 月',
  all: '全部',
};

export function formatLocalDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalMonth(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthDateBounds(month: string): {
  dateFrom: string;
  dateTo: string;
} {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const lastDay = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const mm = String(monthIdx + 1).padStart(2, '0');
  return {
    dateFrom: `${year}-${mm}-01`,
    dateTo: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function shiftYearMonth(year: number, monthIdx: number, deltaMonths: number) {
  const dt = new Date(Date.UTC(year, monthIdx + deltaMonths, 1));
  return {
    year: dt.getUTCFullYear(),
    monthIdx: dt.getUTCMonth(),
  };
}

export function getExpenseCategoryLabel(category: string): string {
  return CATEGORY_LABELS.get(category) ?? category;
}

export function formatCents(amountCents: number): string {
  const sign = amountCents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(amountCents));
  const yuan = Math.floor(abs / 100);
  const fen = String(abs % 100).padStart(2, '0');
  return `${sign}${yuan}.${fen}`;
}

export function formatCentsDisplay(amountCents: number): string {
  const sign = amountCents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(amountCents));
  const yuan = Math.floor(abs / 100).toLocaleString('en-US');
  const fen = String(abs % 100).padStart(2, '0');
  return `${sign}${yuan}.${fen}`;
}

export function resolveExportDateBounds(
  range: ExpenseExportRange,
  today: string,
): { dateFrom: string | null; dateTo: string | null; rangeLabel: string } {
  if (range === 'all') {
    return { dateFrom: null, dateTo: null, rangeLabel: RANGE_LABELS.all };
  }

  const [yStr, mStr] = today.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;

  if (range === 'this_month') {
    const mm = String(monthIdx + 1).padStart(2, '0');
    const bounds = getMonthDateBounds(`${year}-${mm}`);
    return { ...bounds, rangeLabel: RANGE_LABELS.this_month };
  }

  if (range === 'last_month') {
    const prev = shiftYearMonth(year, monthIdx, -1);
    const mm = String(prev.monthIdx + 1).padStart(2, '0');
    const bounds = getMonthDateBounds(`${prev.year}-${mm}`);
    return { ...bounds, rangeLabel: RANGE_LABELS.last_month };
  }

  // Calendar 3 months: current month + previous 2 calendar months
  const start = shiftYearMonth(year, monthIdx, -2);
  const startMonth = `${start.year}-${String(start.monthIdx + 1).padStart(2, '0')}`;
  const endMonth = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  return {
    dateFrom: `${startMonth}-01`,
    dateTo: getMonthDateBounds(endMonth).dateTo,
    rangeLabel: RANGE_LABELS.last_3_months,
  };
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|').trim();
}

export function formatExpenseExportForAi(
  payload: Omit<ExpenseExportPayload, 'promptText'>,
): string {
  const rangeLabel = RANGE_LABELS[payload.range];
  const scopeText =
    payload.dateFrom && payload.dateTo
      ? `${payload.dateFrom} 至 ${payload.dateTo}（${rangeLabel}）`
      : `全部记录（${rangeLabel}）`;

  const categorySummary =
    payload.byCategory.length > 0
      ? payload.byCategory
          .map(
            (c) =>
              `${c.label} ¥${formatCentsDisplay(c.totalCents)} (${(c.ratio * 100).toFixed(1)}%, ${c.count}笔)`,
          )
          .join('｜')
      : '暂无';

  const lines: string[] = [
    '以下是我近期的个人支出账单（单位：人民币），请帮我做一次消费复盘：',
    '1. 指出其中明显非必要、偏冲动、或可削减/替代的消费项，并说明原因；',
    '2. 找出高频小额或隐性累积的大头支出；',
    '3. 结合分类和具体简介，给出 3~5 条可执行、不过度克扣生活质量的省钱建议。',
    '',
    '## 账单概览',
    `- 统计范围：${scopeText}`,
    `- 总支出：¥${formatCentsDisplay(payload.totalCents)}（共 ${payload.count} 笔）`,
    `- 分类汇总：${categorySummary}`,
  ];

  if (payload.byMonth.length > 1) {
    const monthLine = payload.byMonth
      .map((m) => `${m.month} ¥${formatCentsDisplay(m.totalCents)} (${m.count}笔)`)
      .join('｜');
    lines.push(`- 月度汇总：${monthLine}`);
  }

  lines.push('', '## 逐笔明细');

  if (payload.items.length === 0) {
    lines.push('暂无支出记录。');
  } else {
    lines.push('| 日期 | 分类 | 金额(元) | 简介 |');
    lines.push('| --- | --- | ---: | --- |');
    for (const item of payload.items) {
      const note = escapeMarkdownCell(item.note) || '-';
      lines.push(
        `| ${item.spentDate} | ${getExpenseCategoryLabel(item.category)} | ${formatCents(item.amountCents)} | ${note} |`,
      );
    }
  }

  return lines.join('\n');
}

export function buildExpenseExportPayload(
  items: Expense[],
  range: ExpenseExportRange,
  today: string,
  generatedAt = Date.now(),
): ExpenseExportPayload {
  const { dateFrom, dateTo } = resolveExportDateBounds(range, today);
  const filtered = items
    .filter((item) => {
      if (dateFrom && item.spentDate < dateFrom) return false;
      if (dateTo && item.spentDate > dateTo) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.spentDate !== b.spentDate) {
        return b.spentDate.localeCompare(a.spentDate);
      }
      return b.createdAt - a.createdAt;
    });

  let totalCents = 0;
  const catMap = new Map<string, { totalCents: number; count: number }>();
  const monthMap = new Map<string, { totalCents: number; count: number }>();

  for (const item of filtered) {
    totalCents += item.amountCents;
    const catAgg = catMap.get(item.category) ?? { totalCents: 0, count: 0 };
    catAgg.totalCents += item.amountCents;
    catAgg.count += 1;
    catMap.set(item.category, catAgg);

    const month = item.spentDate.slice(0, 7);
    const monthAgg = monthMap.get(month) ?? { totalCents: 0, count: 0 };
    monthAgg.totalCents += item.amountCents;
    monthAgg.count += 1;
    monthMap.set(month, monthAgg);
  }

  const byCategory: ExpenseExportCategorySummary[] = [...catMap.entries()]
    .map(([category, agg]) => ({
      category,
      label: getExpenseCategoryLabel(category),
      totalCents: agg.totalCents,
      count: agg.count,
      ratio: totalCents > 0 ? Number((agg.totalCents / totalCents).toFixed(4)) : 0,
    }))
    .sort((a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category));

  const byMonth: ExpenseExportMonthSummary[] = [...monthMap.entries()]
    .map(([month, agg]) => ({
      month,
      totalCents: agg.totalCents,
      count: agg.count,
    }))
    .sort((a, b) => b.month.localeCompare(a.month));

  const basePayload: Omit<ExpenseExportPayload, 'promptText'> = {
    version: 1,
    generatedAt,
    currency: 'CNY',
    range,
    dateFrom,
    dateTo,
    totalCents,
    count: filtered.length,
    byCategory,
    byMonth,
    items: filtered,
  };

  return {
    ...basePayload,
    promptText: formatExpenseExportForAi(basePayload),
  };
}
