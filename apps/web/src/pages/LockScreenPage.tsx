import { useState, type FormEvent } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { isNativeApp } from '../lib/platform';

interface LockScreenPageProps {
  serverUrl: string;
  error: string | null;
  retryAfterSec: number | null;
  onLogin: (password: string) => Promise<void>;
  onChangeServer: () => void;
}

export function LockScreenPage({
  serverUrl,
  error,
  retryAfterSec,
  onLogin,
  onChangeServer,
}: LockScreenPageProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onLogin(password);
    } catch {
      // Error surfaced via props
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="lock-title">
        <div className="auth-brand">
          <img src="/icon.svg" alt="" className="auth-logo" />
          <div>
            <h1 id="lock-title" className="auth-title">
              拾笺
            </h1>
            <p className="auth-subtitle">
              输入专属密码解锁，本设备 30 天内免重复登录
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-field">
            <label htmlFor="unlock-password" className="field-label">
              访问密码
            </label>
            <input
              id="unlock-password"
              type="password"
              autoComplete="current-password"
              className="text-input"
              placeholder="输入访问密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </div>

          <button
            type="submit"
            className="btn-primary btn-full"
            disabled={submitting || !password.trim()}
          >
            {submitting ? (
              <>
                <Loader2 size={16} />
                正在验证...
              </>
            ) : (
              <>
                <Lock size={16} />
                解锁进入
              </>
            )}
          </button>

          {error && (
            <p className="form-error" role="alert">
              {error}
              {retryAfterSec ? `（约 ${Math.ceil(retryAfterSec / 60)} 分钟后可重试）` : ''}
            </p>
          )}
        </form>

        {(isNativeApp() || serverUrl) && (
          <div className="auth-footer-link">
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: '230px',
              }}
              title={serverUrl || '当前网页同源'}
            >
              {serverUrl || '同源服务器'}
            </span>
            <button type="button" className="link-btn" onClick={onChangeServer}>
              切换服务器
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
