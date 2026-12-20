import { z } from 'zod';
import {
  EXPENSE_CATEGORY_IDS,
  EXPENSE_EXPORT_RANGES,
  MAX_CHECKLIST_TITLE_LENGTH,
  MAX_EXPENSE_AMOUNT_CENTS,
  MAX_EXPENSE_NOTE_LENGTH,
  MAX_ITEM_NOTE_LENGTH,
  MAX_ITEM_TITLE_LENGTH,
  MAX_MEMO_CONTENT_LENGTH,
  MAX_MEMO_IMAGES,
  MEMO_STATUSES,
} from './constants.js';

export const loginSchema = z.object({
  password: z.string().min(1, '请输入访问密码').max(200),
  deviceLabel: z.string().trim().max(100).optional(),
});

export const createMemoSchema = z
  .object({
    content: z.string().max(MAX_MEMO_CONTENT_LENGTH).default(''),
    status: z.enum(MEMO_STATUSES).optional(),
    imageIds: z.array(z.string().min(1)).max(MAX_MEMO_IMAGES).default([]),
  })
  .refine((v) => v.content.trim().length > 0 || v.imageIds.length > 0, {
    message: '文字内容和图片不能同时为空',
  });

export const updateMemoSchema = z
  .object({
    content: z.string().max(MAX_MEMO_CONTENT_LENGTH).optional(),
    status: z.enum(MEMO_STATUSES).optional(),
    imageIds: z.array(z.string().min(1)).max(MAX_MEMO_IMAGES).optional(),
  })
  .refine(
    (v) =>
      v.content !== undefined ||
      v.status !== undefined ||
      v.imageIds !== undefined,
    { message: '至少需要提供一个要更新的字段' },
  );

export const createChecklistSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, '清单名称不能为空')
    .max(MAX_CHECKLIST_TITLE_LENGTH),
});

export const updateChecklistSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, '清单名称不能为空')
      .max(MAX_CHECKLIST_TITLE_LENGTH)
      .optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((v) => v.title !== undefined || v.sortOrder !== undefined, {
    message: '至少需要提供一个要更新的字段',
  });

export const createChecklistItemSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, '条目内容不能为空')
    .max(MAX_ITEM_TITLE_LENGTH),
  note: z.string().trim().max(MAX_ITEM_NOTE_LENGTH).default(''),
});

export const updateChecklistItemSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, '条目内容不能为空')
      .max(MAX_ITEM_TITLE_LENGTH)
      .optional(),
    note: z.string().trim().max(MAX_ITEM_NOTE_LENGTH).optional(),
    checked: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine(
    (v) =>
      v.title !== undefined ||
      v.note !== undefined ||
      v.checked !== undefined ||
      v.sortOrder !== undefined,
    { message: '至少需要提供一个要更新的字段' },
  );

export const reorderIdsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(2000),
});

export const reorderMemosSchema = z.object({
  status: z.enum(MEMO_STATUSES),
  ids: z.array(z.string().min(1)).min(1).max(2000),
});

function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export const spentDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式需为 YYYY-MM-DD')
  .refine(isValidCalendarDate, '请输入有效的日期');

export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, '月份格式需为 YYYY-MM');

export const expenseExportRangeSchema = z.enum(EXPENSE_EXPORT_RANGES);

const expenseNoteSchema = z
  .string()
  .transform((val) => val.replace(/[\r\n]+/g, ' ').trim())
  .pipe(
    z.string().max(MAX_EXPENSE_NOTE_LENGTH, `简介最多 ${MAX_EXPENSE_NOTE_LENGTH} 个字`),
  );

const expenseAmountCentsSchema = z
  .number()
  .int('金额格式无效')
  .min(1, '金额必须大于 0')
  .max(MAX_EXPENSE_AMOUNT_CENTS, '单笔金额不能超过 1,000,000.00 元');

export const createExpenseSchema = z.object({
  amountCents: expenseAmountCentsSchema,
  category: z.enum(EXPENSE_CATEGORY_IDS, { message: '请选择有效的分类' }),
  note: expenseNoteSchema.default(''),
  spentDate: spentDateSchema,
});

export const updateExpenseSchema = z
  .object({
    amountCents: expenseAmountCentsSchema.optional(),
    category: z.enum(EXPENSE_CATEGORY_IDS, { message: '请选择有效的分类' }).optional(),
    note: expenseNoteSchema.optional(),
    spentDate: spentDateSchema.optional(),
  })
  .refine(
    (v) =>
      v.amountCents !== undefined ||
      v.category !== undefined ||
      v.note !== undefined ||
      v.spentDate !== undefined,
    { message: '至少需要提供一个要更新的字段' },
  );

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateMemoInput = z.infer<typeof createMemoSchema>;
export type UpdateMemoInput = z.infer<typeof updateMemoSchema>;
export type CreateChecklistInput = z.infer<typeof createChecklistSchema>;
export type UpdateChecklistInput = z.infer<typeof updateChecklistSchema>;
export type CreateChecklistItemInput = z.infer<typeof createChecklistItemSchema>;
export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;
export type ReorderIdsInput = z.infer<typeof reorderIdsSchema>;
export type ReorderMemosInput = z.infer<typeof reorderMemosSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
