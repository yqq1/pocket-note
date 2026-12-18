import { useRef, useState, type HTMLAttributes } from 'react';
import {
  ArchiveX,
  Check,
  GripVertical,
  Link2,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Memo, MemoStatus } from '@pocket-note/shared';
import { formatRelativeTime } from '../lib/format';
import { RichText } from './RichText';
import { RichLinkInput, type RichLinkInputHandle } from './RichLinkInput';
import { ExpandableText } from './ExpandableText';
import type { ImagePreview } from './ImageLightbox';

interface MemoCardProps {
  memo: Memo;
  flipId: string;
  sortId?: string;
  entryMotion?: 'create' | 'restore';
  onEnterDone?: () => void;
  canDrag?: boolean;
  dragTouchProps?: HTMLAttributes<HTMLElement>;
  dragHandleProps?: HTMLAttributes<HTMLElement>;
  disabled: boolean;
  onUpdate: (
    id: string,
    patch: { content?: string; status?: MemoStatus },
  ) => Promise<void>;
  onDelete: (memo: Memo) => Promise<void>;
  onPreviewImage: (preview: ImagePreview) => void;
}

export function MemoCard({
  memo,
  flipId,
  sortId,
  entryMotion,
  onEnterDone,
  canDrag = false,
  dragTouchProps,
  dragHandleProps,
  disabled,
  onUpdate,
  onDelete,
  onPreviewImage,
}: MemoCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memo.content);
  const [saving, setSaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [editHasSelection, setEditHasSelection] = useState(false);
  const deleteCommitRef = useRef(false);
  const editInputRef = useRef<RichLinkInputHandle>(null);

  const isPinned = memo.status === 'pinned';
  const isAbandoned = memo.status === 'abandoned';

  const commitDelete = () => {
    if (deleteCommitRef.current) return;
    deleteCommitRef.current = true;
    void onDelete(memo);
  };

  const triggerSoftDelete = () => {
    if (disabled || exiting || deleteCommitRef.current) return;
    setExiting(true);
    // Still commit if navigation or filtering unmounts the card mid-fold.
    window.setTimeout(commitDelete, 500);
  };

  const handleSaveEdit = async () => {
    if (saving) return;
    if (!draft.trim() && memo.images.length === 0) return;
    setSaving(true);
    try {
      await onUpdate(memo.id, { content: draft.trim() });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article
      data-flip-id={flipId}
      data-status={memo.status}
      data-entry={exiting ? undefined : entryMotion}
      inert={exiting}
      data-sort-id={sortId}
      className={`memo-row ${isPinned ? 'pinned' : ''} ${isAbandoned ? 'abandoned' : ''} ${exiting ? 'exiting' : ''} ${canDrag && !editing ? 'sortable-card' : ''}`}
      {...(!editing && canDrag ? dragTouchProps : undefined)}
      onAnimationEnd={(e) => {
        if (e.target !== e.currentTarget || e.nativeEvent.pseudoElement) return;
        if (exiting) commitDelete();
        else if (entryMotion) onEnterDone?.();
      }}
    >
      {canDrag && !editing && (
        <span
          className="drag-handle memo-drag-handle"
          title="按住拖动排序"
          aria-hidden="true"
          {...dragHandleProps}
        >
          <GripVertical size={14} />
        </span>
      )}
      {editing ? (
        <div className="memo-edit-box">
          <RichLinkInput
            ref={editInputRef}
            multiline
            className="memo-edit-textarea"
            value={draft}
            autoFocus
            ariaLabel="编辑随手记"
            onChange={setDraft}
            onSubmitShortcut={() => void handleSaveEdit()}
            onEscape={() => {
              setEditing(false);
              setDraft(memo.content);
            }}
            onSelectionChange={setEditHasSelection}
          />
          <div className="memo-edit-actions">
            <button
              type="button"
              className={`btn-ghost smart-paste-btn ${editHasSelection ? 'active' : ''}`}
              style={{ marginRight: 'auto' }}
              title="选中文字后点击，自动嵌入剪贴板链接"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void editInputRef.current?.applySmartPaste()}
            >
              <Link2 size={15} />
              <span>智能粘贴</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setEditing(false);
                setDraft(memo.content);
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={saving || (!draft.trim() && memo.images.length === 0)}
              onClick={() => void handleSaveEdit()}
            >
              保存
            </button>
          </div>
        </div>
      ) : (
        <>
          {memo.content && (
            <ExpandableText>
              <p className="memo-content">
                <RichText text={memo.content} />
              </p>
            </ExpandableText>
          )}

          {memo.images.length > 0 && (
            <div className="memo-images">
              {memo.images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="memo-img-btn"
                  onClick={(e) => onPreviewImage({ url: img.url, source: e.currentTarget })}
                  aria-label="放大查看图片"
                >
                  <img src={img.url} alt="随手记附图" loading="lazy" />
                </button>
              ))}
            </div>
          )}

          <div className="memo-meta">
            <span className="memo-time tabular">
              {isPinned && <Pin size={12} />}
              {formatRelativeTime(memo.createdAt)}
            </span>

            <div className="memo-actions">
              {!isAbandoned && (
                <button
                  type="button"
                  className={`icon-btn memo-pin-btn ${isPinned ? 'active' : ''}`}
                  disabled={disabled}
                  title={isPinned ? '取消置顶' : '置顶'}
                  aria-label={isPinned ? '取消置顶' : '置顶'}
                  onClick={() =>
                    void onUpdate(memo.id, {
                      status: isPinned ? 'normal' : 'pinned',
                    })
                  }
                >
                  {isPinned ? <PinOff size={16} /> : <Pin size={16} />}
                </button>
              )}

              <button
                type="button"
                className="icon-btn"
                disabled={disabled}
                title="编辑"
                aria-label="编辑"
                onClick={() => {
                  setDraft(memo.content);
                  setEditing(true);
                }}
              >
                <Pencil size={15} />
              </button>

              <button
                type="button"
                className="icon-btn"
                disabled={disabled}
                title={isAbandoned ? '恢复到正常列表' : '标记已放弃（沉底）'}
                aria-label={isAbandoned ? '恢复到正常列表' : '标记已放弃'}
                onClick={() =>
                  void onUpdate(memo.id, {
                    status: isAbandoned ? 'normal' : 'abandoned',
                  })
                }
              >
                {isAbandoned ? <RotateCcw size={15} /> : <ArchiveX size={16} />}
              </button>

              <button
                type="button"
                className="icon-btn danger"
                disabled={disabled || exiting}
                title={
                  isAbandoned
                    ? '彻底删除（5秒内可撤销）'
                    : '已完成并删除（5秒内可撤销）'
                }
                aria-label={isAbandoned ? '删除记录' : '已完成并删除'}
                onClick={triggerSoftDelete}
              >
                {isAbandoned ? <Trash2 size={15} /> : <Check size={16} />}
              </button>
            </div>
          </div>
        </>
      )}
    </article>
  );
}
