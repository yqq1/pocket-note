import { useRef, useState } from 'react';
import {
  ArchiveX,
  Check,
  ListPlus,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Memo, MemoStatus } from '@pocket-note/shared';
import { formatRelativeTime, parseTextWithUrls } from '../lib/format';

interface MemoCardProps {
  memo: Memo;
  flipId: string;
  disabled: boolean;
  onUpdate: (
    id: string,
    patch: { content?: string; status?: MemoStatus },
  ) => Promise<void>;
  onDelete: (memo: Memo) => Promise<void>;
  onConvert: (memo: Memo) => void;
  onPreviewImage: (url: string) => void;
}

export function MemoCard({
  memo,
  flipId,
  disabled,
  onUpdate,
  onDelete,
  onConvert,
  onPreviewImage,
}: MemoCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memo.content);
  const [saving, setSaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const deleteCommitRef = useRef(false);

  const isPinned = memo.status === 'pinned';
  const isAbandoned = memo.status === 'abandoned';
  const singleImage =
    memo.content.trim().length > 0 && memo.images.length === 1
      ? (memo.images[0] ?? null)
      : null;
  const segments = parseTextWithUrls(memo.content);

  const triggerSoftDelete = () => {
    if (disabled || exiting || deleteCommitRef.current) return;
    setExiting(true);
    window.setTimeout(() => {
      if (!deleteCommitRef.current) {
        deleteCommitRef.current = true;
        void onDelete(memo);
      }
    }, 155);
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
      className={`memo-row ${isPinned ? 'pinned' : ''} ${isAbandoned ? 'abandoned' : ''} ${exiting ? 'exiting' : ''}`}
      onTransitionEnd={(e) => {
        if (
          exiting &&
          e.target === e.currentTarget &&
          e.propertyName === 'opacity' &&
          !deleteCommitRef.current
        ) {
          deleteCommitRef.current = true;
          void onDelete(memo);
        }
      }}
    >
      {editing ? (
        <div className="memo-edit-box">
          <textarea
            className="memo-edit-textarea"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSaveEdit();
              } else if (e.key === 'Escape') {
                setEditing(false);
                setDraft(memo.content);
              }
            }}
          />
          <div className="memo-edit-actions">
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
          {singleImage ? (
            <div className="memo-body-compact">
              <div className="memo-body-text">
                <p className="memo-content">
                  {segments.map((seg, idx) =>
                    seg.type === 'url' ? (
                      <a
                        key={idx}
                        href={seg.value}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {seg.value}
                      </a>
                    ) : (
                      <span key={idx}>{seg.value}</span>
                    ),
                  )}
                </p>
              </div>

              <button
                type="button"
                className="memo-compact-thumb"
                onClick={() => onPreviewImage(singleImage.url)}
                aria-label="放大查看图片"
              >
                <img
                  src={singleImage.url}
                  alt="随手记附图"
                  loading="lazy"
                />
              </button>
            </div>
          ) : (
            <>
              {memo.content && (
                <p className="memo-content">
                  {segments.map((seg, idx) =>
                    seg.type === 'url' ? (
                      <a
                        key={idx}
                        href={seg.value}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {seg.value}
                      </a>
                    ) : (
                      <span key={idx}>{seg.value}</span>
                    ),
                  )}
                </p>
              )}

              {memo.images.length > 0 && (
                <div className="memo-images">
                  {memo.images.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      className="memo-img-btn"
                      onClick={() => onPreviewImage(img.url)}
                      aria-label="放大查看图片"
                    >
                      <img src={img.url} alt="随手记附图" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </>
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
                  className={`icon-btn ${isPinned ? 'active' : ''}`}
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

              {!isAbandoned && (
                <button
                  type="button"
                  className="icon-btn"
                  disabled={disabled}
                  title="转入清单"
                  aria-label="转入清单"
                  onClick={() => onConvert(memo)}
                >
                  <ListPlus size={16} />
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
