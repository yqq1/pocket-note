import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type {
  Checklist,
  ConvertMemoToChecklistInput,
  Memo,
} from '@pocket-note/shared';
import { AnimatedOverlay } from './AnimatedOverlay';
import { pasteTaskLink } from '../lib/pasteTaskLink';

interface ConvertModalProps {
  memo: Memo | null;
  checklists: Checklist[];
  onClose: () => void;
  onConfirm: (
    memoId: string,
    input: ConvertMemoToChecklistInput,
  ) => Promise<void>;
}

export function ConvertModal({
  memo,
  checklists,
  onClose,
  onConfirm,
}: ConvertModalProps) {
  const lastMemoRef = useRef<Memo | null>(memo);
  if (memo) lastMemoRef.current = memo;
  const activeMemo = memo ?? lastMemoRef.current;

  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [selectedId, setSelectedId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemNote, setItemNote] = useState('');
  const [deleteAfter, setDeleteAfter] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checklistsRef = useRef(checklists);
  checklistsRef.current = checklists;
  const memoId = memo?.id ?? null;

  useEffect(() => {
    if (!memo) return;
    const latestChecklists = checklistsRef.current;
    const lines = memo.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    setMode(latestChecklists.length > 0 ? 'existing' : 'new');
    setSelectedId(latestChecklists[0]?.id ?? '');
    setNewTitle('');
    setItemTitle(lines[0] ?? '来自随手记');
    setItemNote(lines.slice(1).join(' / '));
    setDeleteAfter(true);
    setError(null);
    // Only re-initialize draft when opening or switching target memo; SSE checklist refreshes must not wipe user input
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoId]);

  useEffect(() => {
    if (!memoId) return;
    if (selectedId && !checklists.some((c) => c.id === selectedId)) {
      setSelectedId(checklists[0]?.id ?? '');
    }
  }, [memoId, checklists, selectedId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeMemo || !itemTitle.trim()) return;
    if (mode === 'existing' && !selectedId) return;
    if (mode === 'new' && !newTitle.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(activeMemo.id, {
        checklistId: mode === 'existing' ? selectedId : undefined,
        newChecklistTitle: mode === 'new' ? newTitle.trim() : undefined,
        itemTitle: itemTitle.trim(),
        itemNote: itemNote.trim(),
        deleteMemoAfter: deleteAfter,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '转入清单失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatedOverlay
      open={Boolean(memo)}
      onClose={onClose}
      ariaLabelledBy="convert-title"
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="convert-title" className="modal-title">
            转入清单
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

        <form onSubmit={handleSubmit}>
          {checklists.length > 0 && (
            <div className="modal-field">
              <div
                className="segmented-control"
                style={{ gridTemplateColumns: '1fr 1fr' }}
              >
                <button
                  type="button"
                  className={`segmented-btn ${mode === 'existing' ? 'active' : ''}`}
                  onClick={() => setMode('existing')}
                >
                  加入已有清单
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${mode === 'new' ? 'active' : ''}`}
                  onClick={() => setMode('new')}
                >
                  新建一份清单
                </button>
              </div>
            </div>
          )}

          {mode === 'existing' ? (
            <div className="modal-field">
              <label htmlFor="target-checklist" className="field-label">
                目标清单
              </label>
              <div className="select-wrap">
                <select
                  id="target-checklist"
                  className="text-input select-input"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                >
                  {checklists.map((cl) => (
                    <option key={cl.id} value={cl.id}>
                      {cl.title}（{cl.checkedCount}/{cl.totalCount}）
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} className="select-chevron" />
              </div>
            </div>
          ) : (
            <div className="modal-field">
              <label htmlFor="new-cl-title" className="field-label">
                新清单名称
              </label>
              <input
                id="new-cl-title"
                type="text"
                className="text-input"
                placeholder="输入清单名称"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                autoFocus
              />
            </div>
          )}

          <div className="modal-field">
            <label htmlFor="conv-item-title" className="field-label">
              条目内容
            </label>
            <textarea
              id="conv-item-title"
              className="text-input"
              rows={3}
              style={{ resize: 'none', lineHeight: 1.5 }}
              value={itemTitle}
              onPaste={pasteTaskLink(setItemTitle)}
              onChange={(e) => setItemTitle(e.target.value)}
            />
          </div>

          <div className="modal-field">
            <label htmlFor="conv-item-note" className="field-label">
              简短备注（可选）
            </label>
            <input
              id="conv-item-note"
              type="text"
              className="text-input"
              placeholder="备注（可选）"
              value={itemNote}
              onPaste={pasteTaskLink(setItemNote)}
              onChange={(e) => setItemNote(e.target.value)}
            />
          </div>

          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={deleteAfter}
              onChange={(e) => setDeleteAfter(e.target.checked)}
            />
            <span>转入后从「随手记」中删除原记录</span>
          </label>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={
                submitting ||
                !itemTitle.trim() ||
                (mode === 'new' && !newTitle.trim())
              }
            >
              {submitting ? '正在转入...' : '确认转入'}
            </button>
          </div>
        </form>
      </div>
    </AnimatedOverlay>
  );
}
