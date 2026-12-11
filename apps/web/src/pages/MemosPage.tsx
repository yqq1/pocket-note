import { useRef, useState } from 'react';
import {
  ChevronDown,
  PenLine,
  Pin,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type { Memo, MemoStatus, UploadedImageResponse } from '@pocket-note/shared';
import { AnimatedOverlay } from '../components/AnimatedOverlay';
import { MemoCard } from '../components/MemoCard';
import { MemoComposer } from '../components/MemoComposer';
import { useFlipList } from '../hooks/useFlipList';
import { useSortableList } from '../hooks/useSortableList';

interface MemosPageProps {
  grouped: {
    pinned: Memo[];
    normal: Memo[];
    abandoned: Memo[];
  };
  allCount: number;
  loading: boolean;
  isOffline: boolean;
  getStableKey: (id: string) => string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  mobileComposerOpen: boolean;
  onSetMobileComposerOpen: (open: boolean) => void;
  onUploadImage: (file: File) => Promise<UploadedImageResponse>;
  onCreateMemo: (
    content: string,
    images: UploadedImageResponse[],
  ) => Promise<unknown>;
  onUpdateMemo: (
    id: string,
    patch: { content?: string; status?: MemoStatus },
  ) => Promise<void>;
  onDeleteMemo: (memo: Memo) => Promise<void>;
  onReorderMemos: (status: MemoStatus, ids: string[]) => Promise<void>;
  onDragStateChange?: (dragging: boolean) => void;
  onConvertMemo: (memo: Memo) => void;
  onPreviewImage: (url: string) => void;
  hasAppUpdate?: boolean;
  onOpenSettings: () => void;
}

export function MemosPage({
  grouped,
  allCount,
  loading,
  isOffline,
  getStableKey,
  searchQuery,
  onSearchChange,
  mobileComposerOpen,
  onSetMobileComposerOpen,
  onUploadImage,
  onCreateMemo,
  onUpdateMemo,
  onDeleteMemo,
  onReorderMemos,
  onDragStateChange,
  onConvertMemo,
  onPreviewImage,
  hasAppUpdate = false,
  onOpenSettings,
}: MemosPageProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [abandonedExpanded, setAbandonedExpanded] = useState(true);
  const feedRef = useRef<HTMLDivElement>(null);

  const hasQuery = searchQuery.trim().length > 0;
  const totalVisible =
    grouped.pinned.length + grouped.normal.length + grouped.abandoned.length;
  const showAbandonedList = hasQuery || abandonedExpanded;
  const sortDisabled = isOffline || hasQuery;

  const pinnedSort = useSortableList({
    ids: grouped.pinned.map((m) => m.id),
    disabled: sortDisabled,
    onReorder: (nextIds) => void onReorderMemos('pinned', nextIds),
    onDragStateChange,
  });

  const normalSort = useSortableList({
    ids: grouped.normal.map((m) => m.id),
    disabled: sortDisabled,
    onReorder: (nextIds) => void onReorderMemos('normal', nextIds),
    onDragStateChange,
  });

  const abandonedSort = useSortableList({
    ids: grouped.abandoned.map((m) => m.id),
    disabled: sortDisabled,
    onReorder: (nextIds) => void onReorderMemos('abandoned', nextIds),
    onDragStateChange,
  });

  const isAnyDragging = Boolean(
    pinnedSort.draggingId || normalSort.draggingId || abandonedSort.draggingId,
  );

  const flipKey = isAnyDragging
    ? 'dragging'
    : [
        ...grouped.pinned.map((m) => `p:${getStableKey(m.id)}`),
        ...grouped.normal.map((m) => `n:${getStableKey(m.id)}`),
        ...(showAbandonedList
          ? grouped.abandoned.map((m) => `a:${getStableKey(m.id)}`)
          : []),
      ].join('|');

  useFlipList(feedRef, flipKey);

  return (
    <div className="memos-scroll">
      <div className="memos-container" ref={feedRef}>
        <header className="page-topbar">
          <h1 className="page-heading">
            随手记
            <span className="page-heading-count tabular">
              {grouped.pinned.length + grouped.normal.length}
            </span>
          </h1>

          <div className="topbar-tools">
            {/* Desktop inline search */}
            <div className="search-box desktop-only">
              <Search size={15} className="search-box-icon" />
              <input
                type="search"
                className="search-input"
                placeholder="搜索随手记..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="搜索随手记"
              />
              {hasQuery && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={() => onSearchChange('')}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Mobile search toggle & settings */}
            <button
              type="button"
              className={`icon-btn mobile-only ${mobileSearchOpen || hasQuery ? 'active' : ''}`}
              aria-label="搜索"
              onClick={() => {
                if (mobileSearchOpen && hasQuery) {
                  onSearchChange('');
                }
                setMobileSearchOpen((v) => !v);
              }}
            >
              <Search size={19} />
            </button>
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
        </header>

        {(mobileSearchOpen || hasQuery) && (
          <div className="mobile-search-bar mobile-only">
            <div className="search-box">
              <Search size={16} className="search-box-icon" />
              <input
                type="search"
                className="search-input"
                placeholder="输入关键词搜索..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                autoFocus={mobileSearchOpen}
              />
              {hasQuery && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={() => onSearchChange('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Desktop inline instant composer */}
        <div className="desktop-only">
          <MemoComposer
            disabled={isOffline}
            onUploadImage={onUploadImage}
            onSubmit={async (content, imgs) => {
              await onCreateMemo(content, imgs);
            }}
          />
        </div>

        {/* Feed */}
        {loading && allCount === 0 ? (
          <div className="skeleton-list" aria-label="正在加载记录">
            <div className="skeleton-block" />
            <div className="skeleton-block" style={{ height: 92 }} />
            <div className="skeleton-block" style={{ height: 58 }} />
          </div>
        ) : totalVisible === 0 ? (
          <div className="empty-state">
            {hasQuery ? (
              <>
                <Search size={28} />
                <p className="empty-state-title">没有找到匹配的记录</p>
              </>
            ) : (
              <>
                <Sparkles size={28} />
                <p className="empty-state-title">还没有任何随手记</p>
              </>
            )}
          </div>
        ) : (
          <>
            {grouped.pinned.length > 0 && (
              <section aria-label="置顶记录">
                <div className="section-label">
                  <Pin size={12} />
                  <span>置顶</span>
                </div>
                <div className="memo-list" ref={pinnedSort.containerRef}>
                  {grouped.pinned.map((memo) => {
                    const skey = getStableKey(memo.id);
                    const canDrag = !sortDisabled && grouped.pinned.length > 1;
                    return (
                      <MemoCard
                        key={skey}
                        flipId={skey}
                        sortId={memo.id}
                        canDrag={canDrag}
                        dragTouchProps={pinnedSort.getCardTouchProps(memo.id)}
                        dragHandleProps={pinnedSort.getHandleMouseProps(memo.id)}
                        memo={memo}
                        disabled={isOffline}
                        onUpdate={onUpdateMemo}
                        onDelete={onDeleteMemo}
                        onConvert={onConvertMemo}
                        onPreviewImage={onPreviewImage}
                      />
                    );
                  })}
                </div>
              </section>
            )}

            {grouped.normal.length > 0 && (
              <section aria-label="最新记录">
                {grouped.pinned.length > 0 && (
                  <div className="section-label">最近</div>
                )}
                <div className="memo-list" ref={normalSort.containerRef}>
                  {grouped.normal.map((memo) => {
                    const skey = getStableKey(memo.id);
                    const canDrag = !sortDisabled && grouped.normal.length > 1;
                    return (
                      <MemoCard
                        key={skey}
                        flipId={skey}
                        sortId={memo.id}
                        canDrag={canDrag}
                        dragTouchProps={normalSort.getCardTouchProps(memo.id)}
                        dragHandleProps={normalSort.getHandleMouseProps(memo.id)}
                        memo={memo}
                        disabled={isOffline}
                        onUpdate={onUpdateMemo}
                        onDelete={onDeleteMemo}
                        onConvert={onConvertMemo}
                        onPreviewImage={onPreviewImage}
                      />
                    );
                  })}
                </div>
              </section>
            )}

            {grouped.abandoned.length > 0 && (
              <section className="abandoned-section" aria-label="已放弃记录">
                <button
                  type="button"
                  className="abandoned-toggle"
                  onClick={() => setAbandonedExpanded((v) => !v)}
                  aria-expanded={showAbandonedList}
                >
                  <span className="tabular">
                    已放弃（{grouped.abandoned.length}）
                  </span>
                  <ChevronDown
                    size={16}
                    className={`abandoned-chevron ${showAbandonedList ? 'expanded' : ''}`}
                  />
                </button>

                <div
                  className={`abandoned-collapse ${showAbandonedList ? 'expanded' : ''}`}
                  aria-hidden={!showAbandonedList}
                >
                  <div className="abandoned-collapse-inner">
                    <div className="memo-list" ref={abandonedSort.containerRef}>
                      {grouped.abandoned.map((memo) => {
                        const skey = getStableKey(memo.id);
                        const canDrag =
                          !sortDisabled && grouped.abandoned.length > 1;
                        return (
                          <MemoCard
                            key={skey}
                            flipId={skey}
                            sortId={memo.id}
                            canDrag={canDrag}
                            dragTouchProps={abandonedSort.getCardTouchProps(
                              memo.id,
                            )}
                            dragHandleProps={abandonedSort.getHandleMouseProps(
                              memo.id,
                            )}
                            memo={memo}
                            disabled={isOffline}
                            onUpdate={onUpdateMemo}
                            onDelete={onDeleteMemo}
                            onConvert={onConvertMemo}
                            onPreviewImage={onPreviewImage}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* Mobile composer bottom sheet */}
      <AnimatedOverlay
        open={mobileComposerOpen}
        onClose={() => onSetMobileComposerOpen(false)}
        ariaLabel="新建随手记"
      >
        <div className="modal-panel">
          <div className="modal-header">
            <h2
              className="modal-title"
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <PenLine size={17} />
              随手记一条
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭"
              onClick={() => onSetMobileComposerOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <MemoComposer
            disabled={isOffline}
            autoFocus={mobileComposerOpen}
            placeholder="记点什么..."
            onUploadImage={onUploadImage}
            onSubmit={async (content, imgs) => {
              await onCreateMemo(content, imgs);
            }}
            onSuccess={() => onSetMobileComposerOpen(false)}
          />
        </div>
      </AnimatedOverlay>
    </div>
  );
}
