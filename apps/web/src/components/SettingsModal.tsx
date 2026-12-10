import { LogOut, Server, X } from 'lucide-react';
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
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeServer: () => void;
  onLogout: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  theme,
  serverUrl,
  isOffline,
  sseConnected,
  cacheUpdatedAt,
  onChangeTheme,
  onChangeServer,
  onLogout,
  onClose,
}: SettingsModalProps) {
  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      ariaLabelledBy="settings-title"
    >
      <div className="modal-panel">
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

        <div className="settings-group">
          <span className="field-label">外观主题</span>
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

        <div className="settings-group">
          <span className="field-label">连接状态</span>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'var(--bg-surface)',
              fontSize: '13px',
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div>服务器：{serverUrl || '当前网页同源地址'}</div>
            <div>
              实时同步：
              {isOffline
                ? '离线只读模式'
                : sseConnected
                  ? '已连接（多端自动推送）'
                  : '重连中...'}
            </div>
            {cacheUpdatedAt && (
              <div className="tabular">
                最近同步：{formatRelativeTime(cacheUpdatedAt)}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            type="button"
            className="btn-secondary btn-full"
            onClick={() => {
              onClose();
              onChangeServer();
            }}
          >
            <Server size={15} />
            切换服务器地址
          </button>

          <button
            type="button"
            className="btn-ghost btn-danger-ghost btn-full"
            onClick={() => {
              onClose();
              onLogout();
            }}
          >
            <LogOut size={15} />
            退出当前设备登录
          </button>
        </div>
      </div>
    </AnimatedOverlay>
  );
}
