import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  ListChecks,
  LogOut,
  Moon,
  PenLine,
  Plus,
  Settings,
  Sun,
  SunMoon,
  WifiOff,
  X,
} from 'lucide-react';
import type { Memo } from '@pocket-note/shared';
import { ConvertModal } from './components/ConvertModal';
import { ImageLightbox } from './components/ImageLightbox';
import { ServerSetupModal } from './components/ServerSetupModal';
import { SettingsModal } from './components/SettingsModal';
import { UndoToast } from './components/UndoToast';
import { useAppStats } from './hooks/useAppStats';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useAuthSession } from './hooks/useAuthSession';
import { useChecklists } from './hooks/useChecklists';
import { useMemos } from './hooks/useMemos';
import { useIsMobile, useMobilePager } from './hooks/useMobilePager';
import { useTheme } from './hooks/useTheme';
import { isNativeApp } from './lib/platform';
import { SseClient } from './lib/sse-client';
import { ChecklistsPage } from './pages/ChecklistsPage';
import { LockScreenPage } from './pages/LockScreenPage';
import { MemosPage } from './pages/MemosPage';
import { ServerSetupPage } from './pages/ServerSetupPage';

type ActiveTab = 'memos' | 'checklists';

export function App() {
  const { mode: theme, setTheme, cycleTheme } = useTheme();
  const auth = useAuthSession();

  const [activeTab, setActiveTab] = useState<ActiveTab>('memos');
  const [selectedChecklistId, setSelectedChecklistId] = useState<string | null>(
    null,
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [mobileComposerOpen, setMobileComposerOpen] = useState(false);
  const [mobileCreateListOpen, setMobileCreateListOpen] = useState(false);
  const [mobileAddItemOpen, setMobileAddItemOpen] = useState(false);
  const [convertTarget, setConvertTarget] = useState<Memo | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [isDraggingSort, setIsDraggingSort] = useState(false);

  const isReady = auth.stage === 'ready';
  const isMobile = useIsMobile();
  const activePageIndex: 0 | 1 = activeTab === 'memos' ? 0 : 1;
  const inMobileChecklistDetail =
    activeTab === 'checklists' && mobileDetailOpen;
  const anyOverlayOpen =
    mobileComposerOpen ||
    mobileCreateListOpen ||
    mobileAddItemOpen ||
    Boolean(convertTarget) ||
    settingsOpen ||
    serverModalOpen ||
    Boolean(previewImageUrl);

  const pager = useMobilePager({
    enabled: isReady && isMobile,
    activeIndex: activePageIndex,
    disabled: anyOverlayOpen || isDraggingSort,
    onChangeIndex: (next) => {
      setActiveTab(next === 0 ? 'memos' : 'checklists');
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
    onChecklistsChanged: () => {
      void checklistsState.refresh();
    },
  });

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
        }
      },
    });
    client.start();

    const refreshAll = () => {
      if (document.visibilityState === 'visible') {
        void memosState.refresh();
        void checklistsState.refresh();
      }
    };
    const onOnline = () => {
      void memosState.refresh();
      void checklistsState.refresh();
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
  ]);

  // Android hardware back button handling
  useEffect(() => {
    if (!isNativeApp()) return;
    let handle: { remove: () => Promise<void> } | null = null;

    void CapApp.addListener('backButton', () => {
      if (previewImageUrl) {
        setPreviewImageUrl(null);
      } else if (convertTarget) {
        setConvertTarget(null);
      } else if (serverModalOpen) {
        setServerModalOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (mobileComposerOpen) {
        setMobileComposerOpen(false);
      } else if (mobileAddItemOpen) {
        setMobileAddItemOpen(false);
      } else if (mobileCreateListOpen) {
        setMobileCreateListOpen(false);
      } else if (activeTab === 'checklists' && mobileDetailOpen) {
        setMobileDetailOpen(false);
      } else if (activeTab === 'checklists') {
        setActiveTab('memos');
      } else {
        void CapApp.exitApp();
      }
    }).then((listener) => {
      handle = listener;
    });

    return () => {
      void handle?.remove();
    };
  }, [
    previewImageUrl,
    convertTarget,
    serverModalOpen,
    settingsOpen,
    mobileComposerOpen,
    mobileAddItemOpen,
    mobileCreateListOpen,
    activeTab,
    mobileDetailOpen,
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

  const activeError = memosState.error || checklistsState.error;
  const ThemeIcon =
    theme === 'light' ? Sun : theme === 'dark' ? Moon : SunMoon;
  const themeLabel =
    theme === 'light' ? '浅色外观' : theme === 'dark' ? '深色外观' : '跟随系统';

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label="主导航">
        <div className="sidebar-brand">
          <img src="/icon.svg" alt="" />
          <span className="sidebar-brand-name">拾笺</span>
        </div>

        <nav className="nav-list">
          <button
            type="button"
            className={`nav-item ${activeTab === 'memos' ? 'active' : ''}`}
            onClick={() => setActiveTab('memos')}
          >
            <PenLine size={17} />
            <span>随手记</span>
            <span className="nav-count tabular">{memosState.activeCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'checklists' ? 'active' : ''}`}
            onClick={() => setActiveTab('checklists')}
          >
            <ListChecks size={17} />
            <span>清单</span>
            <span className="nav-count tabular">
              {checklistsState.checklists.length}
            </span>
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
              }}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {isMobile ? (
          <div className="mobile-pager-viewport" ref={pager.viewportRef}>
            <div className="mobile-pager-track" ref={pager.trackRef}>
              <div
                className="mobile-pager-page"
                aria-hidden={activeTab !== 'memos'}
                inert={activeTab !== 'memos'}
              >
                <MemosPage
                  grouped={memosState.grouped}
                  allCount={memosState.allCount}
                  loading={memosState.loading}
                  isOffline={auth.isOffline}
                  getStableKey={memosState.getStableKey}
                  isEnteringKey={memosState.isEnteringKey}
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
                  onConvertMemo={setConvertTarget}
                  onPreviewImage={setPreviewImageUrl}
                  hasAppUpdate={appUpdate.hasUpdate}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              </div>

              <div
                className="mobile-pager-page"
                aria-hidden={activeTab !== 'checklists'}
                inert={activeTab !== 'checklists'}
              >
                <ChecklistsPage
                  mobile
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
            </div>
          </div>
        ) : (
          <div key={activeTab} className="view-stage">
            {activeTab === 'memos' ? (
              <MemosPage
                grouped={memosState.grouped}
                allCount={memosState.allCount}
                loading={memosState.loading}
                isOffline={auth.isOffline}
                getStableKey={memosState.getStableKey}
                isEnteringKey={memosState.isEnteringKey}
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
                onConvertMemo={setConvertTarget}
                onPreviewImage={setPreviewImageUrl}
                hasAppUpdate={appUpdate.hasUpdate}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            ) : (
              <ChecklistsPage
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
            )}
          </div>
        )}
      </main>

      {/* Mobile Minimal Floating Bar: Bottom-Left Pager Dots + Bottom-Right Circular FAB */}
      {isMobile && (
        <div className="mobile-floating-bar">
          <nav
            ref={pager.dotsRef}
            className={`mobile-pager-dots ${inMobileChecklistDetail ? 'hidden' : ''}`}
            aria-label="页面切换"
            aria-hidden={inMobileChecklistDetail}
          >
            <button
              type="button"
              className="pager-dot-hit"
              aria-label="切换到随手记"
              aria-current={activeTab === 'memos' ? 'page' : undefined}
              tabIndex={inMobileChecklistDetail ? -1 : 0}
              onClick={() => {
                setActiveTab('memos');
                setMobileDetailOpen(false);
              }}
            >
              <span className="pager-dot" />
            </button>

            <button
              type="button"
              className="pager-dot-hit"
              aria-label="切换到清单"
              aria-current={activeTab === 'checklists' ? 'page' : undefined}
              tabIndex={inMobileChecklistDetail ? -1 : 0}
              onClick={() => {
                setActiveTab('checklists');
                setMobileDetailOpen(false);
              }}
            >
              <span className="pager-dot" />
            </button>
            <span className="pager-ink" aria-hidden="true" />
          </nav>

          <button
            type="button"
            className="mobile-fab-btn"
            aria-haspopup="dialog"
            aria-expanded={mobileComposerOpen || mobileCreateListOpen || mobileAddItemOpen}
            disabled={auth.isOffline}
            aria-label={
              activeTab === 'memos'
                ? '写一条随手记'
                : inMobileChecklistDetail
                  ? '添加清单条目'
                  : '新建清单'
            }
            onClick={() => {
              if (activeTab === 'memos') {
                setMobileComposerOpen(true);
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
      )}

      {/* Modals & Toasts */}
      <ConvertModal
        memo={convertTarget}
        checklists={checklistsState.checklists}
        onClose={() => setConvertTarget(null)}
        onConfirm={async (memoId, input) => {
          const res = await memosState.convertToChecklist(memoId, input);
          setSelectedChecklistId(res.checklistId);
        }}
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
        url={previewImageUrl}
        onClose={() => setPreviewImageUrl(null)}
      />

      <UndoToast
        toastKey={memosState.pendingUndo?.memo.id ?? null}
        expiresAt={memosState.pendingUndo?.expiresAt ?? null}
        message="已删除该条随手记"
        onUndo={() => void memosState.undoDelete()}
        onDismiss={memosState.dismissUndo}
      />
    </div>
  );
}
