import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, Server, X } from 'lucide-react';
import { isNativeApp } from '../lib/platform';
import { AnimatedOverlay } from './AnimatedOverlay';

interface ServerSetupModalProps {
  open: boolean;
  initialUrl: string;
  onSave: (url: string) => Promise<void>;
  onClose: () => void;
}

export function ServerSetupModal({
  open,
  initialUrl,
  onSave,
  onClose,
}: ServerSetupModalProps) {
  const [url, setUrl] = useState(initialUrl);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUrl(initialUrl);
      setError(null);
    }
  }, [open, initialUrl]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setTesting(true);
    try {
      await onSave(url);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接服务器失败');
    } finally {
      setTesting(false);
    }
  };

  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      ariaLabelledBy="server-modal-title"
    >
      <div className="modal-panel">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 id="server-modal-title" className="modal-title">
            服务器设置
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

        <form onSubmit={handleSubmit}>
          <div className="modal-field">
            <label htmlFor="modal-server-url" className="field-label">
              服务器地址（IP:端口 或域名）
            </label>
            <input
              id="modal-server-url"
              type="url"
              inputMode="url"
              className="text-input"
              placeholder={
                isNativeApp()
                  ? 'http://IP:端口'
                  : '留空使用当前网页同源地址'
              }
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={testing || (isNativeApp() && !url.trim())}
            >
              {testing ? (
                <>
                  <Loader2 size={15} />
                  测试中...
                </>
              ) : (
                <>
                  <Server size={15} />
                  测试并保存
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </AnimatedOverlay>
  );
}
