import {
  ChevronRight,
  Download,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Server,
  X,
} from 'lucide-react';
import type { AppUpdateState } from '../hooks/useAppUpdate';
import type { ThemeMode } from '../lib/storage';
import { formatRelativeTime } from '../lib/format';
import { AnimatedOverlay } from './AnimatedOverlay';

interface SettingsModalProps {
  open: boolean;
  theme: ThemeMode;
  serverUrl: string;
  isOffline: boolean;
  sseConnected: boolean;
  cacheUpdatedAt: number | null;
  appUpdate?: AppUpdateState;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeServer: () => void;
  onLogout: () => void;
  onClose: () => void;
}

function formatBundleSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function SettingsModal({
  open,
  theme,
  serverUrl,
  isOffline,
  sseConnected,
  cacheUpdatedAt,
  appUpdate,
  onChangeTheme,
  onChangeServer,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const isUpdateBusy =
    appUpdate?.status === 'checking' ||
    appUpdate?.status === 'downloading' ||
    appUpdate?.status === 'applying';

  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      ariaLabelledBy="settings-title"
    >
      <div className="modal-panel settings-sheet">
        <div className="sheet-handle" aria-hidden="true" />

        <div className="modal-header">
          <h2 id="settings-title" className="modal-title">
            设置与同步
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

        <div className="settings-stack">
          {/* Theme */}
          <div className="settings-section">
            <span className="settings-section-label">外观主题</span>
            <div className="segmented-control">
              {(
                [
                  ['system', '跟随系统'],
                  ['light', '浅色'],
                  ['dark', '深色'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`segmented-btn ${theme === val ? 'active' : ''}`}
                  onClick={() => onChangeTheme(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Connection status */}
          <div className="settings-section">
            <span className="settings-section-label">连接状态</span>
            <div className="settings-card">
              <div className="settings-row">
                <span className="settings-row-label">服务器</span>
                <span className="settings-row-value">
                  {serverUrl || '当前网页同源'}
                </span>
              </div>
              <div className="settings-row">
                <span className="settings-row-label">实时同步</span>
                <span
                  className={`settings-row-value ${!isOffline && sseConnected ? 'accent' : ''}`}
                >
                  {isOffline
                    ? '离线只读'
                    : sseConnected
                      ? '已连接'
                      : '重连中...'}
                </span>
              </div>
              {cacheUpdatedAt && (
                <div className="settings-row">
                  <span className="settings-row-label">最近同步</span>
                  <span className="settings-row-value tabular">
                    {formatRelativeTime(cacheUpdatedAt)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Mobile OTA hot update */}
          {appUpdate?.supported && (
            <div className="settings-section">
              <span className="settings-section-label">界面热更新</span>
              <div className="settings-card settings-card-padded">
                <div className="settings-update-meta">
                  <span className="tabular">
                    当前版本：{appUpdate.currentVersion}
                  </span>
                  {appUpdate.isCustomBundle && (
                    <span className="settings-update-tag">已热更</span>
                  )}
                </div>

                {appUpdate.hasUpdate && appUpdate.latestBundle && (
                  <div className="settings-update-note accent tabular">
                    发现新版本 {appUpdate.latestBundle.version}（约{' '}
                    {formatBundleSize(appUpdate.latestBundle.sizeBytes)}）
                  </div>
                )}

                {appUpdate.status === 'up-to-date' && (
                  <div className="settings-update-note">当前已是最新版本</div>
                )}

                {appUpdate.status === 'unavailable' && (
                  <div className="settings-update-note">
                    服务器暂未提供热更新包
                  </div>
                )}

                {appUpdate.status === 'error' && appUpdate.error && (
                  <div className="settings-update-note error">
                    {appUpdate.error}
                  </div>
                )}

                <div className="settings-update-actions">
                  {appUpdate.hasUpdate ? (
                    <button
                      type="button"
                      className="btn-primary btn-full"
                      disabled={isOffline || isUpdateBusy}
                      onClick={() => void appUpdate.applyUpdate()}
                    >
                      {isUpdateBusy ? (
                        <Loader2 size={15} className="spin" />
                      ) : (
                        <Download size={15} />
                      )}
                      {appUpdate.status === 'downloading'
                        ? '正在下载更新包...'
                        : appUpdate.status === 'applying'
                          ? '正在应用并重载...'
                          : '立即更新界面'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary btn-full"
                      disabled={isOffline || isUpdateBusy}
                      onClick={() => void appUpdate.checkForUpdate()}
                    >
                      {isUpdateBusy ? (
                        <Loader2 size={15} className="spin" />
                      ) : (
                        <RefreshCw size={15} />
                      )}
                      {appUpdate.status === 'checking'
                        ? '正在检查更新...'
                        : appUpdate.status === 'applying'
                          ? '正在重载界面...'
                          : '检查界面更新'}
                    </button>
                  )}

                  {appUpdate.isCustomBundle && (
                    <button
                      type="button"
                      className="btn-ghost btn-full"
                      disabled={isUpdateBusy}
                      onClick={() => void appUpdate.resetToBuiltin()}
                    >
                      <RotateCcw size={14} />
                      恢复 APK 内置版本
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Device & session actions */}
          <div className="settings-section">
            <div className="settings-card">
              <button
                type="button"
                className="settings-action-row"
                onClick={() => {
                  onClose();
                  onChangeServer();
                }}
              >
                <span className="settings-action-left">
                  <Server size={16} />
                  <span>切换服务器地址</span>
                </span>
                <ChevronRight size={16} className="settings-action-chevron" />
              </button>

              <button
                type="button"
                className="settings-action-row danger"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
              >
                <span className="settings-action-left">
                  <LogOut size={16} />
                  <span>退出当前设备登录</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </AnimatedOverlay>
  );
}
