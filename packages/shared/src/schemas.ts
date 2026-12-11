import { z } from 'zod';
import {
  MAX_CHECKLIST_TITLE_LENGTH,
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

export const convertMemoToChecklistSchema = z
  .object({
    checklistId: z.string().min(1).optional(),
    newChecklistTitle: z
      .string()
      .trim()
      .min(1)
      .max(MAX_CHECKLIST_TITLE_LENGTH)
      .optional(),
    itemTitle: z.string().trim().min(1).max(MAX_ITEM_TITLE_LENGTH).optional(),
    itemNote: z.string().trim().max(MAX_ITEM_NOTE_LENGTH).optional(),
    deleteMemoAfter: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.checklistId || v.newChecklistTitle), {
    message: '请选择已有清单或填写新清单名称',
  });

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

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateMemoInput = z.infer<typeof createMemoSchema>;
export type UpdateMemoInput = z.infer<typeof updateMemoSchema>;
export type ConvertMemoToChecklistInput = z.infer<
  typeof convertMemoToChecklistSchema
>;
export type CreateChecklistInput = z.infer<typeof createChecklistSchema>;
export type UpdateChecklistInput = z.infer<typeof updateChecklistSchema>;
export type CreateChecklistItemInput = z.infer<typeof createChecklistItemSchema>;
export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;
export type ReorderIdsInput = z.infer<typeof reorderIdsSchema>;
export type ReorderMemosInput = z.infer<typeof reorderMemosSchema>;
