import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  ListChecks,
  LogOut,
  Moon,
  PenLine,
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
  const [convertTarget, setConvertTarget] = useState<Memo | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  const isReady = auth.stage === 'ready';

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

        <div key={activeTab} className="view-stage">
          {activeTab === 'memos' ? (
            <MemosPage
              grouped={memosState.grouped}
              allCount={memosState.allCount}
              loading={memosState.loading}
              isOffline={auth.isOffline}
              getStableKey={memosState.getStableKey}
              searchQuery={memosState.searchQuery}
              onSearchChange={memosState.setSearchQuery}
              mobileComposerOpen={mobileComposerOpen}
              onSetMobileComposerOpen={setMobileComposerOpen}
              onUploadImage={memosState.uploadImage}
              onCreateMemo={memosState.createMemo}
              onUpdateMemo={memosState.updateMemo}
              onDeleteMemo={memosState.deleteMemo}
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
              hasAppUpdate={appUpdate.hasUpdate}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-bottom-nav" aria-label="底部导航">
        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'memos' ? 'active' : ''}`}
          onClick={() => setActiveTab('memos')}
        >
          <PenLine size={20} />
          <span>随手记</span>
        </button>

        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'checklists' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('checklists');
            setMobileDetailOpen(false);
          }}
        >
          <ListChecks size={20} />
          <span>清单</span>
        </button>
      </nav>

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

      {memosState.pendingUndo && (
        <UndoToast
          toastKey={memosState.pendingUndo.memo.id}
          message="已删除该条随手记"
          onUndo={() => void memosState.undoDelete()}
          onDismiss={memosState.dismissUndo}
        />
      )}
    </div>
  );
}
