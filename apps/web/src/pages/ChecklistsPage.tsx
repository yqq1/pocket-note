import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  GripVertical,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { Checklist, ChecklistItem } from '@pocket-note/shared';
import { AnimatedOverlay } from '../components/AnimatedOverlay';
import { RichText } from '../components/RichText';
import {
  RichLinkInput,
  type RichLinkInputHandle,
} from '../components/RichLinkInput';
import { useChecklistSelectionMotion } from '../hooks/useChecklistSelectionMotion';
import { ExpandableText } from '../components/ExpandableText';
import { useSortableList } from '../hooks/useSortableList';
import { prefersReducedMotion } from '../hooks/useReducedMotion';

interface ChecklistsPageProps {
  checklists: Checklist[];
  loading: boolean;
  isOffline: boolean;
  selectedId: string | null;
  mobile?: boolean;
  active: boolean;
  mobileDetailOpen: boolean;
  mobileCreateListOpen?: boolean;
  onSetMobileCreateListOpen?: (open: boolean) => void;
  mobileAddItemOpen?: boolean;
  onSetMobileAddItemOpen?: (open: boolean) => void;
  onSelectChecklist: (id: string | null, openMobileDetail?: boolean) => void;
  onCreateChecklist: (title: string) => Promise<Checklist>;
  onRenameChecklist: (id: string, title: string) => Promise<void>;
  onDeleteChecklist: (id: string) => Promise<void>;
  onResetChecklist: (id: string) => Promise<void>;
  onDuplicateChecklist: (id: string) => Promise<Checklist>;
  onAddItem: (checklistId: string, title: string, note: string) => Promise<unknown>;
  onToggleItem: (
    checklistId: string,
    itemId: string,
    checked: boolean,
  ) => Promise<void>;
  onUpdateItem: (
    checklistId: string,
    itemId: string,
    patch: { title?: string; note?: string },
  ) => Promise<void>;
  onDeleteItem: (checklistId: string, itemId: string) => Promise<void>;
  onReorderChecklists: (ids: string[]) => Promise<void>;
  onReorderItems: (checklistId: string, ids: string[]) => Promise<void>;
  onDragStateChange?: (dragging: boolean) => void;
  hasAppUpdate?: boolean;
  onOpenSettings: () => void;
}

export function ChecklistsPage({
  checklists,
  loading,
  isOffline,
  selectedId,
  mobile = false,
  active,
  mobileDetailOpen,
  mobileCreateListOpen = false,
  onSetMobileCreateListOpen,
  mobileAddItemOpen = false,
  onSetMobileAddItemOpen,
  onSelectChecklist,
  onCreateChecklist,
  onRenameChecklist,
  onDeleteChecklist,
  onResetChecklist,
  onDuplicateChecklist,
  onAddItem,
  onToggleItem,
  onUpdateItem,
  onDeleteItem,
  onReorderChecklists,
  onReorderItems,
  onDragStateChange,
  hasAppUpdate = false,
  onOpenSettings,
}: ChecklistsPageProps) {
  const [newListTitle, setNewListTitle] = useState('');
  const [creatingList, setCreatingList] = useState(false);

  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [confirmDeleteList, setConfirmDeleteList] = useState(false);

  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemNote, setNewItemNote] = useState('');
  const [showNoteField, setShowNoteField] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemTitle, setEditItemTitle] = useState('');
  const [editItemNote, setEditItemNote] = useState('');

  const [mobileListTitle, setMobileListTitle] = useState('');
  const [mobileItemTitle, setMobileItemTitle] = useState('');
  const [mobileItemNote, setMobileItemNote] = useState('');
  const mobileItemInputRef = useRef<RichLinkInputHandle>(null);

  const [erasing, setErasing] = useState(false);
  const [justToggledId, setJustToggledId] = useState<string | null>(null);
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const togglePulseTimerRef = useRef<number | null>(null);
  const completeBadgeTimerRef = useRef<number | null>(null);

  const activeChecklist =
    checklists.find((c) => c.id === selectedId) ?? checklists[0] ?? null;
  const showDetail = mobile && mobileDetailOpen && Boolean(activeChecklist);
  const { markerRef, detailRef } = useChecklistSelectionMotion(
    active && !mobile ? activeChecklist?.id : undefined,
  );

  const listSort = useSortableList({
    ids: checklists.map((c) => c.id),
    disabled: isOffline,
    onReorder: (nextIds) => void onReorderChecklists(nextIds),
    onDragStateChange,
  });

  const itemSort = useSortableList({
    ids: activeChecklist ? activeChecklist.items.map((i) => i.id) : [],
    disabled: isOffline || editingItemId !== null,
    onReorder: (nextIds) => {
      if (activeChecklist) {
        void onReorderItems(activeChecklist.id, nextIds);
      }
    },
    onDragStateChange,
  });

  useEffect(() => {
    setRenaming(false);
    setConfirmDeleteList(false);
    setEditingItemId(null);
    setErasing(false);
    setJustToggledId(null);
    setJustCompletedId(null);
  }, [activeChecklist?.id]);

  useEffect(() => {
    if (!mobile && !active) setConfirmDeleteList(false);
  }, [active, mobile]);

  useEffect(() => {
    return () => {
      if (togglePulseTimerRef.current !== null) {
        window.clearTimeout(togglePulseTimerRef.current);
      }
      if (completeBadgeTimerRef.current !== null) {
        window.clearTimeout(completeBadgeTimerRef.current);
      }
    };
  }, []);

  const handleUserToggleItem = (
    checklist: Checklist,
    item: ChecklistItem,
    nextChecked: boolean,
  ) => {
    if (isOffline) return;
    setErasing(false);
    if (nextChecked) {
      setJustToggledId(item.id);
      if (togglePulseTimerRef.current !== null) {
        window.clearTimeout(togglePulseTimerRef.current);
      }
      togglePulseTimerRef.current = window.setTimeout(() => {
        setJustToggledId((cur) => (cur === item.id ? null : cur));
      }, 220);

      const willCompleteAll =
        checklist.totalCount > 0 &&
        checklist.checkedCount < checklist.totalCount &&
        checklist.checkedCount + 1 === checklist.totalCount;
      if (willCompleteAll) {
        setJustCompletedId(checklist.id);
        if (completeBadgeTimerRef.current !== null) {
          window.clearTimeout(completeBadgeTimerRef.current);
        }
        completeBadgeTimerRef.current = window.setTimeout(() => {
          setJustCompletedId((cur) => (cur === checklist.id ? null : cur));
        }, 300);
      }
    } else {
      setJustCompletedId((cur) => (cur === checklist.id ? null : cur));
    }
    void onToggleItem(checklist.id, item.id, nextChecked);
  };

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault();
    if (!newListTitle.trim() || creatingList || isOffline) return;
    setCreatingList(true);
    try {
      const created = await onCreateChecklist(newListTitle.trim());
      setNewListTitle('');
      onSelectChecklist(created.id, true);
    } finally {
      setCreatingList(false);
    }
  };

  const handleMobileCreateList = async (e: FormEvent) => {
    e.preventDefault();
    if (!mobileListTitle.trim() || creatingList || isOffline) return;
    setCreatingList(true);
    try {
      const created = await onCreateChecklist(mobileListTitle.trim());
      setMobileListTitle('');
      onSetMobileCreateListOpen?.(false);
      onSelectChecklist(created.id, true);
    } finally {
      setCreatingList(false);
    }
  };

  const submitMobileAddItem = async (keepOpen: boolean) => {
    if (!activeChecklist || !mobileItemTitle.trim() || addingItem || isOffline) {
      return;
    }
    setAddingItem(true);
    try {
      await onAddItem(
        activeChecklist.id,
        mobileItemTitle.trim(),
        mobileItemNote.trim(),
      );
      setMobileItemTitle('');
      setMobileItemNote('');
      if (keepOpen) {
        window.requestAnimationFrame(() => {
          mobileItemInputRef.current?.focus();
        });
      } else {
        onSetMobileAddItemOpen?.(false);
      }
    } finally {
      setAddingItem(false);
    }
  };

  const handleSaveRename = async () => {
    if (!activeChecklist || !titleDraft.trim()) {
      setRenaming(false);
      return;
    }
    if (titleDraft.trim() !== activeChecklist.title) {
      await onRenameChecklist(activeChecklist.id, titleDraft.trim());
    }
    setRenaming(false);
  };

  const handleAddItem = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!activeChecklist || !newItemTitle.trim() || addingItem || isOffline) {
      return;
    }
    setAddingItem(true);
    try {
      await onAddItem(
        activeChecklist.id,
        newItemTitle.trim(),
        newItemNote.trim(),
      );
      setNewItemTitle('');
      setNewItemNote('');
      setShowNoteField(false);
    } finally {
      setAddingItem(false);
    }
  };

  const startEditItem = (item: ChecklistItem) => {
    setEditingItemId(item.id);
    setEditItemTitle(item.title);
    setEditItemNote(item.note);
  };

  const saveEditItem = async (checklistId: string, itemId: string) => {
    if (!editItemTitle.trim()) return;
    await onUpdateItem(checklistId, itemId, {
      title: editItemTitle.trim(),
      note: editItemNote.trim(),
    });
    setEditingItemId(null);
  };

  const progressPct =
    activeChecklist && activeChecklist.totalCount > 0
      ? Math.round(
          (activeChecklist.checkedCount / activeChecklist.totalCount) * 100,
        )
      : 0;
  const isAllDone =
    Boolean(activeChecklist) &&
    activeChecklist!.totalCount > 0 &&
    activeChecklist!.checkedCount === activeChecklist!.totalCount;

  return (
    <div className="checklists-layout">
      {/* Left pane (or full screen on mobile when list view is active) */}
      <aside
        className="checklists-pane"
        inert={showDetail}
      >
        <div className="checklists-pane-header">
          <h1 className="page-heading">
            清单
            <span className="page-heading-count mobile-only tabular">
              {checklists.length}
            </span>
          </h1>
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label={hasAppUpdate ? '设置（有可用界面更新）' : '设置'}
            onClick={onOpenSettings}
          >
            <Settings size={19} />
            {hasAppUpdate && <span className="icon-btn-dot" aria-hidden="true" />}
          </button>
        </div>

        <form className="new-checklist-form desktop-only" onSubmit={handleCreateList}>
          <input
            type="text"
            className="new-checklist-input"
            placeholder={isOffline ? '离线只读' : '新建清单'}
            value={newListTitle}
            disabled={isOffline}
            onChange={(e) => setNewListTitle(e.target.value)}
            aria-label="新建清单名称"
          />
          <button
            type="submit"
            className="btn-primary"
            style={{ minHeight: '38px', padding: '0 12px' }}
            disabled={isOffline || creatingList || !newListTitle.trim()}
            aria-label="创建清单"
          >
            <Plus size={16} />
          </button>
        </form>

        {loading && checklists.length === 0 ? (
          <div className="skeleton-list" aria-label="正在加载清单">
            <div className="skeleton-block" style={{ height: 58 }} />
            <div className="skeleton-block" style={{ height: 58 }} />
          </div>
        ) : checklists.length === 0 ? (
          <div className="empty-state">
            <ListChecks size={28} />
            <p className="empty-state-title">还没有清单</p>
          </div>
        ) : (
          <div className="checklist-summary-list" ref={listSort.containerRef}>
            {checklists.map((cl) => {
              const pct =
                cl.totalCount > 0
                  ? Math.round((cl.checkedCount / cl.totalCount) * 100)
                  : 0;
              const isSelected = activeChecklist?.id === cl.id;
              const canDragList = !isOffline && checklists.length > 1;
              return (
                <div
                  key={cl.id}
                  data-sort-id={cl.id}
                  role="button"
                  aria-current={isSelected ? 'true' : undefined}
                  tabIndex={0}
                  className={`checklist-summary-item ${isSelected ? 'active' : ''} ${canDragList ? 'sortable-card' : ''}`}
                  {...(canDragList ? listSort.getCardTouchProps(cl.id) : undefined)}
                  onClick={() => onSelectChecklist(cl.id, true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectChecklist(cl.id, true);
                    }
                  }}
                >
                  {!mobile && isSelected && (
                    <span ref={markerRef} className="checklist-marker" aria-hidden="true" />
                  )}
                  {canDragList && (
                    <span
                      className="drag-handle summary-drag-handle"
                      title="按住拖动排序"
                      aria-hidden="true"
                      {...listSort.getHandleMouseProps(cl.id)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GripVertical size={13} />
                    </span>
                  )}
                  <div className="checklist-summary-top">
                    <span className="checklist-summary-title">{cl.title}</span>
                    <span
                      className={`checklist-summary-count tabular ${cl.totalCount > 0 && cl.checkedCount === cl.totalCount ? 'done' : ''}`}
                    >
                      {cl.checkedCount}/{cl.totalCount}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ transform: `scaleX(${pct / 100})` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right detail pane (or full screen on mobile when detail is open) */}
      <section
        key={mobile ? undefined : activeChecklist?.id}
        ref={detailRef}
        className="checklist-detail-pane"
        inert={mobile && !showDetail}
        aria-label="清单详情"
      >
        {!activeChecklist ? (
          <div className="empty-state" style={{ margin: 'auto' }}>
            <ListChecks size={32} />
            <p className="empty-state-title">选择或新建一份清单</p>
          </div>
        ) : (
          <>
            <div className="checklist-detail-scroll" key={mobile ? activeChecklist.id : undefined}>
              <div className="checklist-detail-inner">
                {/* Mobile back row */}
                <div className="mobile-only" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ marginLeft: -10 }}
                    onClick={() => onSelectChecklist(activeChecklist.id, false)}
                  >
                    <ArrowLeft size={18} />
                    <span>返回清单</span>
                  </button>
                </div>

                <div className="detail-header">
                  <div className="detail-title-wrap">
                    {renaming ? (
                      <input
                        type="text"
                        className="detail-title-input"
                        value={titleDraft}
                        autoFocus
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onBlur={() => void handleSaveRename()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename();
                          if (e.key === 'Escape') setRenaming(false);
                        }}
                      />
                    ) : (
                      <ExpandableText key={activeChecklist.id}>
                        <button
                          type="button"
                          className="detail-title-btn"
                          disabled={isOffline}
                          title="点击重命名清单"
                          onClick={() => {
                            setTitleDraft(activeChecklist.title);
                            setRenaming(true);
                          }}
                        >
                          {activeChecklist.title}
                        </button>
                      </ExpandableText>
                    )}
                  </div>

                  <div className="detail-actions">
                    <button
                      type="button"
                      className={`btn-ghost ${isAllDone ? 'reset-highlight' : ''}`}
                      disabled={isOffline || activeChecklist.checkedCount === 0}
                      title="一键取消全部勾选（方便下次复用）"
                      onClick={(event) => {
                        if (!prefersReducedMotion()) {
                          setErasing(true);
                          const icon = event.currentTarget.querySelector('svg');
                          icon?.getAnimations().forEach((animation) => animation.cancel());
                          icon?.animate(
                            [{ rotate: '0deg' }, { rotate: '-155deg', offset: 0.55 }, { rotate: '0deg' }],
                            { duration: 360, easing: 'ease-in-out' },
                          );
                        }
                        void onResetChecklist(activeChecklist.id);
                      }}
                    >
                      <RotateCcw size={15} />
                      <span className="desktop-only">重置勾选</span>
                    </button>

                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={isOffline}
                      title="复制一份独立的新清单"
                      onClick={async () => {
                        const dup = await onDuplicateChecklist(
                          activeChecklist.id,
                        );
                        onSelectChecklist(dup.id, true);
                      }}
                    >
                      <Copy size={15} />
                      <span className="desktop-only">复制</span>
                    </button>

                    <span className="detail-actions-divider" aria-hidden="true" />

                    {confirmDeleteList ? (
                      <button
                        type="button"
                        className="btn-secondary btn-danger-ghost"
                        disabled={isOffline}
                        onClick={async () => {
                          await onDeleteChecklist(activeChecklist.id);
                          onSelectChecklist(null, false);
                        }}
                      >
                        确认删除
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn danger"
                        disabled={isOffline}
                        title="删除清单"
                        aria-label="删除清单"
                        onClick={() => setConfirmDeleteList(true)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="detail-progress-meta tabular" style={{ marginTop: 12 }}>
                  {isAllDone ? (
                    <span
                      className={`completion-badge ${justCompletedId === activeChecklist.id ? 'just-completed' : ''}`}
                    >
                      <CheckCircle2 size={15} />
                      全部已确认（{activeChecklist.totalCount}/{activeChecklist.totalCount}）
                    </span>
                  ) : (
                    <span>
                      已确认 {activeChecklist.checkedCount} /{' '}
                      {activeChecklist.totalCount} 项
                    </span>
                  )}
                  <span style={isAllDone ? { color: 'var(--accent-text)', fontWeight: 600 } : undefined}>
                    {progressPct}%
                  </span>
                </div>

                <div
                  className={`progress-track large ${isAllDone ? 'completed' : ''}`}
                  style={{ marginTop: 6 }}
                >
                  <div
                    className="progress-fill"
                    style={{ transform: `scaleX(${progressPct / 100})` }}
                  />
                </div>

                {activeChecklist.items.length === 0 ? (
                  <div className="empty-state">
                    <p className="empty-state-title">清单还是空的</p>
                  </div>
                ) : (
                  <div className="checklist-items-list" data-erasing={erasing || undefined} ref={itemSort.containerRef}>
                    {activeChecklist.items.map((item) => {
                      const isEditing = editingItemId === item.id;
                      const canDragItem =
                        !isOffline && !isEditing && activeChecklist.items.length > 1;
                      return (
                        <div
                          key={item.id}
                          data-sort-id={item.id}
                          className={`check-item-row ${item.checked ? 'checked' : ''} ${item.note ? 'has-note' : ''} ${canDragItem ? 'sortable-card' : ''}`}
                          {...(canDragItem
                            ? itemSort.getCardTouchProps(item.id)
                            : undefined)}
                        >
                          {canDragItem && (
                            <span
                              className="drag-handle item-drag-handle"
                              title="按住拖动排序"
                              aria-hidden="true"
                              {...itemSort.getHandleMouseProps(item.id)}
                            >
                              <GripVertical size={14} />
                            </span>
                          )}
                          <button
                            type="button"
                            className="check-toggle-btn"
                            disabled={isOffline}
                            role="checkbox"
                            aria-checked={item.checked}
                            aria-label={`标记「${item.title}」为${item.checked ? '未完成' : '已完成'}`}
                            onClick={() =>
                              handleUserToggleItem(
                                activeChecklist,
                                item,
                                !item.checked,
                              )
                            }
                          >
                            <span
                              className={`check-box ${item.checked ? 'checked' : ''} ${justToggledId === item.id ? 'just-toggled' : ''}`}
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  className="check-mark-path"
                                  pathLength={1}
                                  d="M2.4 8.1 Q4.6 9.5 6.3 12 Q9.1 7.2 13.6 3.6"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </span>
                          </button>

                          {isEditing ? (
                            <div className="check-item-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <RichLinkInput
                                multiline={false}
                                inlineSmartPasteButton
                                className="text-input checklist-edit-title-input"
                                value={editItemTitle}
                                onChange={setEditItemTitle}
                                autoFocus
                                ariaLabel="编辑条目标题"
                                onSubmitShortcut={() =>
                                  void saveEditItem(activeChecklist.id, item.id)
                                }
                                onEscape={() => setEditingItemId(null)}
                              />
                              <RichLinkInput
                                multiline={false}
                                inlineSmartPasteButton
                                className="add-note-input"
                                placeholder="备注（可选）"
                                value={editItemNote}
                                onChange={setEditItemNote}
                                ariaLabel="编辑条目备注"
                                onSubmitShortcut={() =>
                                  void saveEditItem(activeChecklist.id, item.id)
                                }
                                onEscape={() => setEditingItemId(null)}
                              />
                              <div className="memo-edit-actions">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => setEditingItemId(null)}
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ minHeight: 36 }}
                                  disabled={!editItemTitle.trim()}
                                  onClick={() =>
                                    void saveEditItem(activeChecklist.id, item.id)
                                  }
                                >
                                  保存
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div
                                className="check-item-body"
                                onClick={() => {
                                  if (!isOffline) {
                                    handleUserToggleItem(
                                      activeChecklist,
                                      item,
                                      !item.checked,
                                    );
                                  }
                                }}
                                style={{ cursor: isOffline ? 'default' : 'pointer' }}
                              >
                                <ExpandableText>
                                  <div className="check-item-title">
                                    <span className="check-title-ink"><RichText text={item.title} /></span>
                                  </div>
                                  {item.note && (
                                    <div className="check-item-note">
                                      <RichText text={item.note} />
                                    </div>
                                  )}
                                </ExpandableText>
                              </div>

                              <div className="check-item-actions">
                                <button
                                  type="button"
                                  className="icon-btn"
                                  disabled={isOffline}
                                  title="编辑条目或备注"
                                  aria-label="编辑条目"
                                  onClick={() => startEditItem(item)}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn danger"
                                  disabled={isOffline}
                                  title="删除条目"
                                  aria-label="删除条目"
                                  onClick={() =>
                                    void onDeleteItem(
                                      activeChecklist.id,
                                      item.id,
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* Bottom quick-add item dock (desktop inline-sticky; mobile uses bottom-right + sheet) */}
                <div className="add-item-dock desktop-only">
                  <form className="add-item-form" onSubmit={handleAddItem}>
                    <div className="add-item-row">
                      <RichLinkInput
                        multiline={false}
                        inlineSmartPasteButton
                        className="add-item-input"
                        placeholder={
                          isOffline ? '离线只读模式' : '添加新条目...'
                        }
                        value={newItemTitle}
                        disabled={isOffline}
                        onChange={setNewItemTitle}
                        onSubmitShortcut={() => void handleAddItem()}
                        ariaLabel="新清单条目"
                      />
                      <button
                        type="button"
                        className={`note-toggle-btn ${showNoteField ? 'active' : ''}`}
                        disabled={isOffline}
                        title="添加简短备注"
                        aria-label="添加简短备注"
                        aria-pressed={showNoteField}
                        onClick={() => setShowNoteField((v) => !v)}
                      >
                        <StickyNote size={15} />
                        <span>备注</span>
                      </button>
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={isOffline || addingItem || !newItemTitle.trim()}
                      >
                        添加
                      </button>
                    </div>

                    {!mobile && (
                      <div className="add-note-slot" inert={!showNoteField}>
                        <div>
                          <RichLinkInput
                            multiline={false}
                            inlineSmartPasteButton
                            className="add-note-input"
                            placeholder="备注（可选）"
                            value={newItemNote}
                            disabled={isOffline}
                            onChange={setNewItemNote}
                            onSubmitShortcut={() => void handleAddItem()}
                            ariaLabel="新清单条目备注"
                          />
                        </div>
                      </div>
                    )}
                  </form>
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Mobile Create Checklist Bottom Sheet */}
      <AnimatedOverlay
        fabSheet
        open={mobileCreateListOpen}
        onClose={() => onSetMobileCreateListOpen?.(false)}
        ariaLabelledBy="mobile-create-list-title"
      >
        <div className="modal-panel">
          <div className="modal-header">
            <h2
              id="mobile-create-list-title"
              className="modal-title"
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <ListChecks size={17} />
              新建清单
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭"
              onClick={() => onSetMobileCreateListOpen?.(false)}
            >
              <X size={18} />
            </button>
          </div>
          <form onSubmit={handleMobileCreateList}>
            <div className="modal-field">
              <input
                type="text"
                className="text-input"
                placeholder="输入清单名称"
                value={mobileListTitle}
                disabled={isOffline}
                autoFocus={mobileCreateListOpen}
                onChange={(e) => setMobileListTitle(e.target.value)}
                aria-label="清单名称"
              />
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onSetMobileCreateListOpen?.(false)}
              >
                取消
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={isOffline || creatingList || !mobileListTitle.trim()}
              >
                {creatingList ? '正在创建...' : '创建'}
              </button>
            </div>
          </form>
        </div>
      </AnimatedOverlay>

      {/* Mobile Add Checklist Item Bottom Sheet */}
      <AnimatedOverlay
        fabSheet
        open={mobileAddItemOpen && Boolean(activeChecklist)}
        onClose={() => onSetMobileAddItemOpen?.(false)}
        ariaLabelledBy="mobile-add-item-title"
      >
        <div className="modal-panel">
          <div className="modal-header">
            <h2
              id="mobile-add-item-title"
              className="modal-title"
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <Plus size={17} />
              添加清单条目
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭"
              onClick={() => onSetMobileAddItemOpen?.(false)}
            >
              <X size={18} />
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitMobileAddItem(false);
            }}
          >
            <div className="modal-field">
              <RichLinkInput
                ref={mobileItemInputRef}
                multiline={false}
                inlineSmartPasteButton
                className="text-input"
                placeholder="添加新条目..."
                value={mobileItemTitle}
                disabled={isOffline}
                autoFocus={mobileAddItemOpen}
                onChange={setMobileItemTitle}
                onSubmitShortcut={() => void submitMobileAddItem(false)}
                ariaLabel="条目内容"
              />
            </div>
            <div className="modal-field">
              <RichLinkInput
                multiline={false}
                inlineSmartPasteButton
                className="text-input"
                placeholder="备注（可选）"
                value={mobileItemNote}
                disabled={isOffline}
                onChange={setMobileItemNote}
                onSubmitShortcut={() => void submitMobileAddItem(false)}
                ariaLabel="条目备注"
              />
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                disabled={isOffline || addingItem || !mobileItemTitle.trim()}
                onClick={() => void submitMobileAddItem(true)}
              >
                添加并继续
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={isOffline || addingItem || !mobileItemTitle.trim()}
              >
                {addingItem ? '添加中...' : '添加'}
              </button>
            </div>
          </form>
        </div>
      </AnimatedOverlay>
    </div>
  );
}
