import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  Coffee,
  ListChecks,
  LogOut,
  Moon,
  PenLine,
  Plus,
  Settings,
  Sun,
  SunMoon,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {
  formatLocalMonth,
  type CreateExpenseInput,
  type Expense,
} from '@pocket-note/shared';
import { ExpenseFormModal } from './components/ExpenseFormModal';
import { ImageLightbox, type ImagePreview } from './components/ImageLightbox';
import { ServerSetupModal } from './components/ServerSetupModal';
import { SettingsModal } from './components/SettingsModal';
import { UndoToast } from './components/UndoToast';
import { useAppStats } from './hooks/useAppStats';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useAuthSession } from './hooks/useAuthSession';
import { useChecklists } from './hooks/useChecklists';
import { useExpenses } from './hooks/useExpenses';
import { useMemos } from './hooks/useMemos';
import { useIsMobile, useMobilePager } from './hooks/useMobilePager';
import { useTheme } from './hooks/useTheme';
import type { GameId } from './lib/break-games';
import { isNativeApp } from './lib/platform';
import { SseClient } from './lib/sse-client';
import { BreakPage } from './pages/BreakPage';
import { ChecklistsPage } from './pages/ChecklistsPage';
import { LedgerPage } from './pages/LedgerPage';
import { LockScreenPage } from './pages/LockScreenPage';
import { MemosPage } from './pages/MemosPage';
import { ServerSetupPage } from './pages/ServerSetupPage';

const TABS = ['memos', 'checklists', 'ledger', 'break'] as const;
const TAB_LABELS = ['随手记', '清单', '记账', '歇一会'] as const;
const TAB_ICONS = [PenLine, ListChecks, Wallet, Coffee] as const;
type ActiveTab = typeof TABS[number];

export function App() {
  const { mode: theme, setTheme, cycleTheme } = useTheme();
  const auth = useAuthSession();

  const [activeTab, setActiveTab] = useState<ActiveTab>('memos');
  const [breakGame, setBreakGame] = useState<GameId | null>(null);
  const [selectedChecklistId, setSelectedChecklistId] = useState<string | null>(
    null,
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [mobileComposerOpen, setMobileComposerOpen] = useState(false);
  const [mobileCreateListOpen, setMobileCreateListOpen] = useState(false);
  const [mobileAddItemOpen, setMobileAddItemOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [ledgerMonth, setLedgerMonth] = useState(() => formatLocalMonth());
  const [lastUndoSource, setLastUndoSource] = useState<'memo' | 'expense' | null>(null);
  const [previewImage, setPreviewImage] = useState<ImagePreview | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [isDraggingSort, setIsDraggingSort] = useState(false);

  const isReady = auth.stage === 'ready';
  const isMobile = useIsMobile();
  const activePageIndex = TABS.indexOf(activeTab);
  const inBreakGame = activeTab === 'break' && breakGame !== null;
  const inMobileChecklistDetail =
    activeTab === 'checklists' && mobileDetailOpen;
  const anyOverlayOpen =
    mobileComposerOpen ||
    mobileCreateListOpen ||
    mobileAddItemOpen ||
    expenseModalOpen ||
    settingsOpen ||
    serverModalOpen ||
    Boolean(previewImage);

  const pager = useMobilePager({
    enabled: isReady && isMobile,
    activeIndex: activePageIndex,
    disabled: anyOverlayOpen || isDraggingSort || inBreakGame,
    pageCount: TABS.length,
    onChangeIndex: (next) => {
      const tab = TABS[next];
      if (tab) setActiveTab(tab);
    },
  });

  const appUpdate = useAppUpdate({
    api: auth.api,
    enabled: isReady,
    isOffline: auth.isOffline,
  });

  const appStats = useAppStats({
    api: auth.api,
    enabled: isReady,
    open: settingsOpen,
  });

  const checklistsState = useChecklists({
    api: auth.api,
    enabled: isReady,
    onOnline: auth.markOnline,
    onOffline: auth.markOffline,
  });

  const memosState = useMemos({
    api: auth.api,
    enabled: isReady,
    onOnline: auth.markOnline,
    onOffline: auth.markOffline,
  });

  const expensesState = useExpenses({
    api: auth.api,
    enabled: isReady,
    onOnline: auth.markOnline,
    onOffline: auth.markOffline,
  });

  useEffect(() => {
    if (memosState.pendingUndo) {
      setLastUndoSource('memo');
    }
  }, [memosState.pendingUndo?.memo.id, memosState.pendingUndo?.expiresAt]);

  useEffect(() => {
    if (expensesState.pendingUndo) {
      setLastUndoSource('expense');
    }
  }, [expensesState.pendingUndo?.expense.id, expensesState.pendingUndo?.expiresAt]);

  // SSE live sync + visibilitychange / online auto-refresh
  useEffect(() => {
    if (!isReady || !auth.token) return;

    const client = new SseClient({
      api: auth.api,
      deviceId: auth.deviceId,
      onStatusChange: setSseConnected,
      onEvent: (event) => {
        if (event.type === 'memos:changed') {
          void memosState.refresh();
        } else if (event.type === 'checklists:changed') {
          void checklistsState.refresh();
        } else if (event.type === 'expenses:changed') {
          void expensesState.refresh();
        }
      },
    });
    client.start();

    const refreshAll = () => {
      if (document.visibilityState === 'visible') {
        void memosState.refresh();
        void checklistsState.refresh();
        void expensesState.refresh();
      }
    };
    const onOnline = () => {
      void memosState.refresh();
      void checklistsState.refresh();
      void expensesState.refresh();
    };

    document.addEventListener('visibilitychange', refreshAll);
    window.addEventListener('online', onOnline);

    return () => {
      client.stop();
      document.removeEventListener('visibilitychange', refreshAll);
      window.removeEventListener('online', onOnline);
    };
  }, [
    isReady,
    auth.token,
    auth.api,
    auth.deviceId,
    memosState.refresh,
    checklistsState.refresh,
    expensesState.refresh,
  ]);

  // Android hardware back button handling
  useEffect(() => {
    if (!isNativeApp()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('backButton', () => {
      if (previewImage) {
        setPreviewImage(null);
      } else if (serverModalOpen) {
        setServerModalOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (expenseModalOpen) {
        setExpenseModalOpen(false);
      } else if (mobileComposerOpen) {
        setMobileComposerOpen(false);
      } else if (mobileAddItemOpen) {
        setMobileAddItemOpen(false);
      } else if (mobileCreateListOpen) {
        setMobileCreateListOpen(false);
      } else if (activeTab === 'checklists' && mobileDetailOpen) {
        setMobileDetailOpen(false);
      } else if (inBreakGame) {
        setBreakGame(null);
      } else if (activeTab === 'break') {
        setActiveTab('ledger');
      } else if (activeTab === 'ledger') {
        setActiveTab('checklists');
      } else if (activeTab === 'checklists') {
        setActiveTab('memos');
      } else {
        void CapApp.exitApp();
      }
    }).then((listener) => {
      if (disposed) void listener.remove();
      else handle = listener;
    });

    return () => {
      disposed = true;
      void handle?.remove();
    };
  }, [
    previewImage,
    serverModalOpen,
    settingsOpen,
    expenseModalOpen,
    mobileComposerOpen,
    mobileAddItemOpen,
    mobileCreateListOpen,
    activeTab,
    mobileDetailOpen,
    inBreakGame,
  ]);

  if (auth.stage === 'booting') {
    return (
      <main className="auth-screen">
        <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>正在打开拾笺...</p>
      </main>
    );
  }

  if (auth.stage === 'server-setup') {
    return (
      <ServerSetupPage
        initialUrl={auth.serverUrl}
        onSave={auth.testAndSaveServerUrl}
        onCancel={auth.canCancelServerSetup ? auth.cancelServerSetup : undefined}
      />
    );
  }

  if (auth.stage === 'locked') {
    return (
      <LockScreenPage
        serverUrl={auth.serverUrl}
        error={auth.authError}
        retryAfterSec={auth.retryAfterSec}
        onLogin={auth.login}
        onChangeServer={auth.openServerSetup}
      />
    );
  }

  const activeError =
    memosState.error || checklistsState.error || expensesState.error;
  const activeUndoSource: 'memo' | 'expense' | null =
    lastUndoSource === 'expense'
      ? expensesState.pendingUndo
        ? 'expense'
        : memosState.pendingUndo
          ? 'memo'
          : null
      : memosState.pendingUndo
        ? 'memo'
        : expensesState.pendingUndo
          ? 'expense'
          : null;

  const handleSaveExpense = async (
    input: CreateExpenseInput,
    editingId: string | null,
  ) => {
    const saved = editingId
      ? await expensesState.updateExpense(editingId, input)
      : await expensesState.createExpense(input);
    setLedgerMonth(saved.spentDate.slice(0, 7));
  };
  const ThemeIcon =
    theme === 'light' ? Sun : theme === 'dark' ? Moon : SunMoon;
  const themeLabel =
    theme === 'light' ? '浅色外观' : theme === 'dark' ? '深色外观' : '跟随系统';

  return (
    <div className="app-shell" data-break-game={inBreakGame || undefined}>
      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label="主导航">
        <div className="sidebar-brand">
          <img src="/icon.svg" alt="" />
          <span className="sidebar-brand-name">拾笺</span>
        </div>

        <nav className="nav-list" data-active={activeTab}>
          <button
            type="button"
            className={`nav-item ${activeTab === 'memos' ? 'active' : ''}`}
            aria-current={activeTab === 'memos' ? 'page' : undefined}
            onClick={() => setActiveTab('memos')}
          >
            <PenLine size={17} />
            <span>随手记</span>
            <span className="nav-count tabular">{memosState.activeCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'checklists' ? 'active' : ''}`}
            aria-current={activeTab === 'checklists' ? 'page' : undefined}
            onClick={() => setActiveTab('checklists')}
          >
            <ListChecks size={17} />
            <span>清单</span>
            <span className="nav-count tabular">
              {checklistsState.checklists.length}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'ledger' ? 'active' : ''}`}
            aria-current={activeTab === 'ledger' ? 'page' : undefined}
            onClick={() => setActiveTab('ledger')}
          >
            <Wallet size={17} />
            <span>记账</span>
            <span className="nav-count tabular">
              {expensesState.currentMonthCount}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'break' ? 'active' : ''}`}
            aria-current={activeTab === 'break' ? 'page' : undefined}
            onClick={() => setActiveTab('break')}
          >
            <Coffee size={17} />
            <span>歇一会</span>
          </button>
        </nav>

        <div className="sidebar-spacer" />

        <div className="sync-status-row">
          <span className={`sync-dot ${auth.isOffline ? 'offline' : ''}`} />
          <span>
            {auth.isOffline
              ? '离线只读'
              : sseConnected
                ? '多端实时同步中'
                : '已连接服务器'}
          </span>
        </div>

        <div className="sidebar-actions">
          <button
            type="button"
            className="nav-item"
            onClick={cycleTheme}
            title="切换浅色 / 深色 / 跟随系统"
          >
            <ThemeIcon size={16} />
            <span>{themeLabel}</span>
          </button>

          <button
            type="button"
            className="nav-item"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
            <span>设置</span>
          </button>

          <button
            type="button"
            className="nav-item"
            onClick={() => void auth.logout()}
          >
            <LogOut size={16} />
            <span>退出登录</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-area">
        {auth.isOffline && (
          <div className="offline-banner" role="status">
            <WifiOff size={15} />
            <span>当前离线，正展示本地缓存（只读），恢复网络后自动同步</span>
          </div>
        )}

        {activeError && (
          <div className="error-banner" role="alert">
            <span>{activeError}</span>
            <button
              type="button"
              aria-label="关闭错误提示"
              onClick={() => {
                memosState.clearError();
                checklistsState.clearError();
                expensesState.clearError();
              }}
            >
              <X size={15} />
            </button>
          </div>
        )}

        <div
          className={isMobile ? 'mobile-pager-viewport' : 'view-stage'}
          ref={pager.viewportRef}
        >
          <div className={isMobile ? 'mobile-pager-track' : 'desktop-pages'} ref={pager.trackRef}>
            <div
              className={isMobile ? 'mobile-pager-page' : 'desktop-page'}
              aria-hidden={activeTab !== 'memos'}
              inert={activeTab !== 'memos'}
            >
              <MemosPage
                grouped={memosState.grouped}
                allCount={memosState.allCount}
                loading={memosState.loading}
                isOffline={auth.isOffline}
                getStableKey={memosState.getStableKey}
                getEntryMotion={memosState.getEntryMotion}
                onEnterDone={memosState.clearEnteringKey}
                searchQuery={memosState.searchQuery}
                onSearchChange={memosState.setSearchQuery}
                mobileComposerOpen={mobileComposerOpen}
                onSetMobileComposerOpen={setMobileComposerOpen}
                onUploadImage={memosState.uploadImage}
                onCreateMemo={memosState.createMemo}
                onUpdateMemo={memosState.updateMemo}
                onDeleteMemo={memosState.deleteMemo}
                onReorderMemos={memosState.reorderMemos}
                onDragStateChange={setIsDraggingSort}
                onPreviewImage={setPreviewImage}
                hasAppUpdate={appUpdate.hasUpdate}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </div>

            <div
              className={isMobile ? 'mobile-pager-page' : 'desktop-page'}
              aria-hidden={activeTab !== 'checklists'}
              inert={activeTab !== 'checklists'}
            >
              <ChecklistsPage
                mobile={isMobile}
                active={activeTab === 'checklists'}
                checklists={checklistsState.checklists}
                loading={checklistsState.loading}
                isOffline={auth.isOffline}
                selectedId={selectedChecklistId}
                mobileDetailOpen={mobileDetailOpen}
                mobileCreateListOpen={mobileCreateListOpen}
                onSetMobileCreateListOpen={setMobileCreateListOpen}
                mobileAddItemOpen={mobileAddItemOpen}
                onSetMobileAddItemOpen={setMobileAddItemOpen}
                onSelectChecklist={(id, openMobile) => {
                  setSelectedChecklistId(id);
                  if (openMobile !== undefined) {
                    setMobileDetailOpen(openMobile);
                  }
                }}
                onCreateChecklist={checklistsState.createChecklist}
                onRenameChecklist={checklistsState.renameChecklist}
                onDeleteChecklist={checklistsState.deleteChecklist}
                onResetChecklist={checklistsState.resetChecklist}
                onDuplicateChecklist={checklistsState.duplicateChecklist}
                onAddItem={checklistsState.addItem}
                onToggleItem={checklistsState.toggleItem}
                onUpdateItem={checklistsState.updateItem}
                onDeleteItem={checklistsState.deleteItem}
                onReorderChecklists={checklistsState.reorderChecklists}
                onReorderItems={checklistsState.reorderItems}
                onDragStateChange={setIsDraggingSort}
                hasAppUpdate={appUpdate.hasUpdate}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </div>

            <div
              className={isMobile ? 'mobile-pager-page' : 'desktop-page'}
              aria-hidden={activeTab !== 'ledger'}
              inert={activeTab !== 'ledger'}
            >
              <LedgerPage
                mobile={isMobile}
                selectedMonth={ledgerMonth}
                onSelectMonth={setLedgerMonth}
                expenses={expensesState.expenses}
                loading={expensesState.loading}
                isOffline={auth.isOffline}
                hasAppUpdate={appUpdate.hasUpdate}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenMobileCreate={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                onCreateExpense={expensesState.createExpense}
                onEditExpense={(expense) => {
                  setEditingExpense(expense);
                  setExpenseModalOpen(true);
                }}
                onDeleteExpense={expensesState.deleteExpense}
              />
            </div>

            <div
              className={isMobile ? 'mobile-pager-page' : 'desktop-page'}
              aria-hidden={activeTab !== 'break'}
              inert={activeTab !== 'break'}
            >
              <BreakPage
                active={activeTab === 'break'}
                game={breakGame}
                hasAppUpdate={appUpdate.hasUpdate}
                onGameChange={setBreakGame}
                onSettings={() => setSettingsOpen(true)}
              />
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Minimal Floating Bar: Bottom-Left Pager Dots + Bottom-Right Circular FAB */}
      {isMobile && (
        <div className="mobile-floating-bar">
          <nav
            ref={pager.dotsRef}
            data-tab={activeTab}
            className={`mobile-pager-dots mobile-pager-nav ${inMobileChecklistDetail || inBreakGame ? 'hidden' : ''}`}
            aria-label="页面切换"
            aria-hidden={inMobileChecklistDetail || inBreakGame}
          >
            <span className="pager-nav-pill" aria-hidden="true" />
            {TABS.map((tab, i) => {
              const Icon = TAB_ICONS[i]!;
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  className={`pager-dot-hit pager-nav-btn ${isActive ? 'active' : ''}`}
                  aria-label={`切换到${TAB_LABELS[i]}`}
                  aria-current={isActive ? 'page' : undefined}
                  title={TAB_LABELS[i]}
                  tabIndex={inMobileChecklistDetail || inBreakGame ? -1 : 0}
                  onClick={() => {
                    setActiveTab(tab);
                    setMobileDetailOpen(false);
                  }}
                >
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                </button>
              );
            })}
          </nav>

          <div className="mobile-fab-motion" inert={activeTab === 'break'}>
            <button
              type="button"
              className="mobile-fab-btn"
              aria-haspopup="dialog"
              aria-expanded={
                mobileComposerOpen ||
                mobileCreateListOpen ||
                mobileAddItemOpen ||
                (expenseModalOpen && !editingExpense)
              }
              disabled={auth.isOffline}
              aria-label={
                activeTab === 'memos'
                  ? '写一条随手记'
                  : activeTab === 'ledger'
                    ? '记一笔支出'
                    : inMobileChecklistDetail
                      ? '添加清单条目'
                      : '新建清单'
              }
              onClick={() => {
                if (activeTab === 'memos') {
                  setMobileComposerOpen(true);
                } else if (activeTab === 'ledger') {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                } else if (inMobileChecklistDetail) {
                  setMobileAddItemOpen(true);
                } else {
                  setMobileCreateListOpen(true);
                }
              }}
            >
              <Plus size={26} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      )}

      {/* Modals & Toasts */}
      <ExpenseFormModal
        open={expenseModalOpen}
        mobile={isMobile}
        expense={editingExpense}
        isOffline={auth.isOffline}
        onSave={handleSaveExpense}
        onDelete={expensesState.deleteExpense}
        onClose={() => setExpenseModalOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        serverUrl={auth.serverUrl}
        isOffline={auth.isOffline}
        sseConnected={sseConnected}
        cacheUpdatedAt={auth.cacheUpdatedAt}
        stats={appStats.stats}
        statsLoading={appStats.loading}
        api={auth.api}
        cachedExpenses={expensesState.expenses}
        appUpdate={appUpdate}
        onChangeTheme={setTheme}
        onChangeServer={() => setServerModalOpen(true)}
        onLogout={() => void auth.logout()}
        onClose={() => setSettingsOpen(false)}
      />

      <ServerSetupModal
        open={serverModalOpen}
        initialUrl={auth.serverUrl}
        onSave={auth.testAndSaveServerUrl}
        onClose={() => setServerModalOpen(false)}
      />

      <ImageLightbox
        preview={previewImage}
        onClose={() => setPreviewImage(null)}
      />

      <UndoToast
        toastKey={
          activeUndoSource === 'expense'
            ? (expensesState.pendingUndo?.expense.id ?? null)
            : (memosState.pendingUndo?.memo.id ?? null)
        }
        expiresAt={
          activeUndoSource === 'expense'
            ? (expensesState.pendingUndo?.expiresAt ?? null)
            : (memosState.pendingUndo?.expiresAt ?? null)
        }
        message={
          activeUndoSource === 'expense'
            ? '已删除该笔支出'
            : '已删除该条随手记'
        }
        onUndo={() => {
          if (activeUndoSource === 'expense') {
            void expensesState.undoDelete();
          } else {
            void memosState.undoDelete();
          }
        }}
        onDismiss={() => {
          if (activeUndoSource === 'expense') {
            expensesState.dismissUndo();
          } else {
            memosState.dismissUndo();
          }
        }}
      />
    </div>
  );
}
