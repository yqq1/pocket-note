import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Server,
  X,
} from 'lucide-react';
import {
  buildExpenseExportPayload,
  formatCentsDisplay,
  formatLocalDate,
  type AppStats,
  type Expense,
  type ExpenseExportRange,
} from '@pocket-note/shared';
import type { AppUpdateState } from '../hooks/useAppUpdate';
import { useLiquidPillScrub, type PillSelectOrigin } from '../hooks/useLiquidPillScrub';
import type { ThemeRevealOrigin } from '../hooks/useTheme';
import type { ApiClient } from '../lib/api-client';
import { writeClipboardText } from '../lib/clipboard';
import type { ThemeMode } from '../lib/storage';
import { formatRelativeTime } from '../lib/format';
import { CopyAiButton } from './lucian/CopyAiButton';
import { PeriodRangeControl, type PeriodOption } from './lucian/PeriodRangeControl';
import { StatNumber } from './StatNumber';
import { AnimatedOverlay } from './AnimatedOverlay';

const EXPORT_RANGE_OPTIONS: ReadonlyArray<{
  value: ExpenseExportRange;
  label: string;
}> = [
  { value: 'this_month', label: '本月' },
  { value: 'last_month', label: '上月' },
  { value: 'last_3_months', label: '近 3 月' },
  { value: 'all', label: '全部' },
];

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

function ThemeSegmentedControl({
  value,
  onChange,
}: {
  value: ThemeMode;
  onChange: (mode: ThemeMode, origin?: ThemeRevealOrigin) => void;
}) {
  const activeIndex = Math.max(
    0,
    THEME_OPTIONS.findIndex((o) => o.value === value),
  );

  const handleSelectIndex = useCallback(
    (index: number, origin?: PillSelectOrigin) => {
      const opt = THEME_OPTIONS[index];
      if (opt) onChange(opt.value, origin);
    },
    [onChange],
  );

  const scrub = useLiquidPillScrub({
    count: THEME_OPTIONS.length,
    activeIndex,
    onSelect: handleSelectIndex,
  });

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    const nextIdx = (index + delta + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    const opt = THEME_OPTIONS[nextIdx];
    if (!opt) return;
    onChange(opt.value, scrub.getItemCenter(nextIdx));
    scrub.focusItem(nextIdx);
  };

  return (
    <div
      ref={scrub.containerRef}
      className="ux segmented-control theme-liquid-seg liquid-pill-track"
      role="radiogroup"
      aria-label="外观主题"
      {...scrub.containerHandlers}
    >
      <span
        ref={scrub.thumbRef}
        className="theme-liquid-thumb liquid-pill-thumb"
        aria-hidden="true"
      />
      {THEME_OPTIONS.map((opt, i) => {
        const checked = value === opt.value;
        return (
          <button
            key={opt.value}
            ref={scrub.getItemRef(i)}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={`segmented-btn liquid-pill-opt ${checked ? 'active' : ''}`}
            onClick={(event) => onChange(opt.value, event)}
            onKeyDown={(e) => handleKeyDown(i, e)}
          >
            <span className="liquid-pill-label">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface SettingsModalProps {
  open: boolean;
  theme: ThemeMode;
  serverUrl: string;
  isOffline: boolean;
  sseConnected: boolean;
  cacheUpdatedAt: number | null;
  stats: AppStats | null;
  statsLoading: boolean;
  api: ApiClient;
  cachedExpenses: Expense[];
  appUpdate?: AppUpdateState;
  onChangeTheme: (mode: ThemeMode, origin?: ThemeRevealOrigin) => void;
  onChangeServer: () => void;
  onLogout: () => void;
  onClose: () => void;
}

function formatStartedDate(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function calcCompanionDays(startedAt: number): number {
  const start = new Date(startedAt);
  const startDay = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  ).getTime();
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const diffDays = Math.floor((today - startDay) / 86_400_000);
  return Math.max(1, diffDays + 1);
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
  stats,
  statsLoading,
  api,
  cachedExpenses,
  appUpdate,
  onChangeTheme,
  onChangeServer,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const [exportRange, setExportRange] = useState<ExpenseExportRange>('this_month');
  const [exportBusy, setExportBusy] = useState(false);
  const [copiedSignal, setCopiedSignal] = useState(0);
  const [exportStatus, setExportStatus] = useState<{
    tone: 'neutral' | 'accent' | 'error';
    message: string;
  } | null>(null);
  const [exportFallbackText, setExportFallbackText] = useState<string | null>(null);

  const periodOptions = useMemo<PeriodOption[]>(() => {
    const today = formatLocalDate();
    return EXPORT_RANGE_OPTIONS.map((opt) => {
      const summary = buildExpenseExportPayload(cachedExpenses, opt.value, today);
      return {
        value: opt.value,
        label: opt.label,
        count: summary.count,
        totalCents: summary.totalCents,
      };
    });
  }, [cachedExpenses, open]);

  useEffect(() => {
    if (!open) {
      setExportStatus(null);
      setExportFallbackText(null);
    }
  }, [open]);

  const handleCopyForAi = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    setExportStatus(null);
    setExportFallbackText(null);
    const today = formatLocalDate();

    try {
      let payload;
      let usedOfflineFallback = false;
      if (isOffline) {
        payload = buildExpenseExportPayload(cachedExpenses, exportRange, today);
        usedOfflineFallback = true;
      } else {
        try {
          payload = await api.exportExpenses(exportRange, today);
        } catch {
          payload = buildExpenseExportPayload(cachedExpenses, exportRange, today);
          usedOfflineFallback = true;
        }
      }

      if (payload.count === 0) {
        setExportStatus({
          tone: 'neutral',
          message: usedOfflineFallback
            ? '离线缓存中该范围暂无支出记录'
            : '当前范围暂无支出记录',
        });
        return;
      }

      const copied = await writeClipboardText(payload.promptText);
      const sourceNote = usedOfflineFallback ? '（基于本地缓存）' : '';
      if (copied) {
        setCopiedSignal((n) => n + 1);
        setExportStatus({
          tone: 'accent',
          message: `已复制 ${payload.count} 笔支出（共 ¥${formatCentsDisplay(payload.totalCents)}）${sourceNote}，可直接粘贴给 AI 分析`,
        });
      } else {
        setExportFallbackText(payload.promptText);
        setExportStatus({
          tone: 'neutral',
          message: `浏览器限制自动复制${sourceNote}，请长按或全选下方文本手动复制`,
        });
      }
    } catch (err) {
      setExportStatus({
        tone: 'error',
        message: err instanceof Error ? err.message : '导出账单失败',
      });
    } finally {
      setExportBusy(false);
    }
  };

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
          <span className="field-label">使用足迹</span>
          <div className="stats-card">
            <div className="stats-companion tabular">
              {stats
                ? <>始于 {formatStartedDate(stats.startedAt)} · 已陪伴 <StatNumber value={calcCompanionDays(stats.startedAt)} /> 天</>
                : statsLoading
                  ? '正在同步使用足迹...'
                  : '暂无离线缓存数据'}
            </div>
            <div className="stats-grid">
              <div className="stats-cell">
                <span className="stats-value tabular">
                  <StatNumber value={stats?.memosCreated} />
                </span>
                <span className="stats-label">随手记记录</span>
              </div>
              <div className="stats-cell">
                <span className="stats-value tabular">
                  <StatNumber value={stats?.memosCompleted} />
                </span>
                <span className="stats-label">随手记完成</span>
              </div>
              <div className="stats-cell">
                <span className="stats-value tabular">
                  <StatNumber value={stats?.checklistItemsChecked} />
                </span>
                <span className="stats-label">清单确认</span>
              </div>
              <div className="stats-cell">
                <span className="stats-value tabular">
                  <StatNumber value={stats?.checklistsCompleted} />
                </span>
                <span className="stats-label">清单全完成</span>
              </div>
            </div>
          </div>
        </div>

        <div className="settings-group">
          <span className="field-label">外观主题</span>
          <ThemeSegmentedControl value={theme} onChange={onChangeTheme} />
        </div>

        <div className="settings-group">
          <span className="field-label">账单导出（给 AI 分析）</span>
          <div className="settings-export-card">
            <PeriodRangeControl
              options={periodOptions}
              value={exportRange}
              onChange={(next) => {
                setExportRange(next);
                setExportStatus(null);
                setExportFallbackText(null);
              }}
            />

            <CopyAiButton
              busy={exportBusy}
              copiedSignal={copiedSignal}
              onClick={() => void handleCopyForAi()}
            />

            {exportStatus && (
              <div
                className={`settings-export-status tabular ${exportStatus.tone === 'accent' ? 'accent' : exportStatus.tone === 'error' ? 'error' : ''}`}
                role="status"
              >
                {exportStatus.message}
              </div>
            )}

            {exportFallbackText && (
              <textarea
                readOnly
                className="settings-export-fallback"
                aria-label="导出的 AI 账单文本"
                value={exportFallbackText}
                onFocus={(e) => e.currentTarget.select()}
              />
            )}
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

        {appUpdate?.supported && (
          <div className="settings-group">
            <span className="field-label">界面热更新</span>
            <div className="settings-update-card">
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

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            type="button"
            className="btn-secondary btn-full"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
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
