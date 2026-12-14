import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type SetStateAction,
} from 'react';
import { ImagePlus, Loader2, RotateCcw, Send, X } from 'lucide-react';
import { MAX_MEMO_IMAGES, type UploadedImageResponse } from '@pocket-note/shared';
import { pasteTaskLink } from '../lib/pasteTaskLink';

export interface ComposerDraftState {
  content: string;
  images: UploadedImageResponse[];
}

export interface FailedDraftBanner {
  error: string;
  onRestore: () => void;
  onDismiss: () => void;
}

interface MemoComposerProps {
  disabled: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  controlledDraft?: ComposerDraftState;
  onDraftChange?: (updater: (prev: ComposerDraftState) => ComposerDraftState) => void;
  fireAndForget?: boolean;
  failedBanner?: FailedDraftBanner | null;
  onUploadImage: (file: File) => Promise<UploadedImageResponse>;
  onSubmit: (content: string, images: UploadedImageResponse[]) => Promise<void>;
  onSuccess?: () => void;
}

export function MemoComposer({
  disabled,
  autoFocus = false,
  placeholder = '记点什么...',
  controlledDraft,
  onDraftChange,
  fireAndForget = false,
  failedBanner = null,
  onUploadImage,
  onSubmit,
  onSuccess,
}: MemoComposerProps) {
  const [localContent, setLocalContent] = useState('');
  const [localImages, setLocalImages] = useState<UploadedImageResponse[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isControlled = Boolean(controlledDraft && onDraftChange);
  const content = isControlled ? controlledDraft!.content : localContent;
  const images = isControlled ? controlledDraft!.images : localImages;
  const imagesLenRef = useRef(images.length);
  imagesLenRef.current = images.length;

  const setDraftContent = (next: SetStateAction<string>) => {
    if (isControlled && onDraftChange) {
      onDraftChange((prev) => ({
        ...prev,
        content: typeof next === 'function' ? next(prev.content) : next,
      }));
    } else {
      setLocalContent(next);
    }
  };

  const setDraftImages = (next: SetStateAction<UploadedImageResponse[]>) => {
    if (isControlled && onDraftChange) {
      onDraftChange((prev) => ({
        ...prev,
        images: typeof next === 'function' ? next(prev.images) : next,
      }));
    } else {
      setLocalImages(next);
    }
  };

  const clearDraft = () => {
    if (isControlled && onDraftChange) {
      onDraftChange(() => ({ content: '', images: [] }));
    } else {
      setLocalContent('');
      setLocalImages([]);
    }
  };

  useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
    }
  }, [autoFocus]);

  // Auto-grow textarea height immediately without lagged transition
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [content]);

  const handleFiles = async (files: File[]) => {
    if (disabled || files.length === 0) return;
    const remaining = MAX_MEMO_IMAGES - imagesLenRef.current;
    if (remaining <= 0) {
      setLocalError(`最多附加 ${MAX_MEMO_IMAGES} 张图片`);
      return;
    }

    const toUpload = files.slice(0, remaining);
    setLocalError(null);
    setUploadingCount((c) => c + toUpload.length);

    for (const file of toUpload) {
      try {
        const uploaded = await onUploadImage(file);
        setDraftImages((prev) => [...prev, uploaded]);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : '图片上传失败');
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    void handleFiles(list);
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles = items
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleFiles(imageFiles);
      return;
    }
    pasteTaskLink(setDraftContent)(e);
  };

  const canSend =
    !disabled &&
    !submitting &&
    uploadingCount === 0 &&
    (content.trim().length > 0 || images.length > 0);

  const handleSend = async () => {
    if (!canSend) return;
    const prevContent = content;
    const prevImages = images;
    setLocalError(null);

    if (fireAndForget) {
      // Clear draft synchronously & dismiss sheet immediately; parent handles async failure/recovery safely
      clearDraft();
      onSuccess?.();
      void onSubmit(prevContent.trim(), prevImages);
      return;
    }

    setSubmitting(true);
    clearDraft();
    onSuccess?.();
    try {
      await onSubmit(prevContent.trim(), prevImages);
    } catch (err) {
      setDraftContent(prevContent);
      setDraftImages(prevImages);
      setLocalError(err instanceof Error ? err.message : '记录失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="composer-card">
      {failedBanner && (
        <div className="failed-draft-banner" role="alert">
          <span>上一条发送失败：{failedBanner.error}</span>
          <div className="failed-draft-actions">
            <button
              type="button"
              className="link-btn"
              onClick={failedBanner.onRestore}
            >
              <RotateCcw size={13} style={{ marginRight: 3, verticalAlign: '-2px' }} />
              恢复原草稿
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              aria-label="忽略失败草稿"
              onClick={failedBanner.onDismiss}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <textarea
        ref={textareaRef}
        className="composer-textarea"
        placeholder={disabled ? '离线只读' : placeholder}
        value={content}
        disabled={disabled}
        onChange={(e) => setDraftContent(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        rows={2}
        aria-label="随手记输入框"
      />

      {images.length > 0 && (
        <div className="composer-previews">
          {images.map((img) => (
            <div key={img.id} className="preview-thumb">
              <img src={img.url} alt="待发送图片预览" />
              <button
                type="button"
                className="preview-remove"
                aria-label="移除图片"
                onClick={() =>
                  setDraftImages((prev) => prev.filter((item) => item.id !== img.id))
                }
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {localError && (
        <p className="form-error" role="alert">
          {localError}
        </p>
      )}

      <div className="composer-footer">
        <div className="composer-left">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={handleFileChange}
          />
          <button
            type="button"
            className="btn-ghost"
            disabled={disabled || images.length >= MAX_MEMO_IMAGES}
            onClick={() => fileInputRef.current?.click()}
            title="上传图片"
          >
            {uploadingCount > 0 ? (
              <Loader2 size={16} />
            ) : (
              <ImagePlus size={16} />
            )}
            <span>
              {uploadingCount > 0 ? `上传中 (${uploadingCount})` : '图片'}
            </span>
          </button>
          <span className="composer-hint desktop-only">
            Ctrl+V 贴图 · Ctrl+Enter 发送
          </span>
        </div>

        <button
          type="button"
          className="btn-primary"
          disabled={!canSend}
          onClick={() => void handleSend()}
        >
          <Send size={15} />
          <span>{submitting ? '保存中' : '记录'}</span>
        </button>
      </div>
    </div>
  );
}
