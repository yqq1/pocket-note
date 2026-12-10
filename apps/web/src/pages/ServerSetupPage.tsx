import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, Server } from 'lucide-react';
import { isNativeApp } from '../lib/platform';

interface ServerSetupPageProps {
  initialUrl: string;
  onSave: (url: string) => Promise<void>;
  onCancel?: () => void;
}

export function ServerSetupPage({
  initialUrl,
  onSave,
  onCancel,
}: ServerSetupPageProps) {
  const [url, setUrl] = useState(initialUrl);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!onCancel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setTesting(true);
    try {
      await onSave(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接服务器失败');
    } finally {
      setTesting(false);
    }
  };

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="setup-title">
        <div className="auth-brand">
          <img src="/icon.svg" alt="" className="auth-logo" />
          <div>
            <h1 id="setup-title" className="auth-title">
              连接你的服务器
            </h1>
            <p className="auth-subtitle">
              输入部署好的拾笺服务地址，自动测试连通性
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-field">
            <label htmlFor="server-url-input" className="field-label">
              服务器地址（IP:端口 或域名）
            </label>
            <input
              id="server-url-input"
              type="url"
              inputMode="url"
              className="text-input"
              placeholder={
                isNativeApp()
                  ? '例如 http://123.45.67.89:3080'
                  : '留空表示使用当前网页同源地址'
              }
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
            />
          </div>

          <button
            type="submit"
            className="btn-primary btn-full"
            disabled={testing || (isNativeApp() && !url.trim())}
          >
            {testing ? (
              <>
                <Loader2 size={16} className="spin" />
                正在测试连接...
              </>
            ) : (
              <>
                <Server size={16} />
                测试并保存
                <ArrowRight size={16} />
              </>
            )}
          </button>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>

        {onCancel && (
          <div className="auth-footer-link">
            <span />
            <button type="button" className="link-btn" onClick={onCancel}>
              返回
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
