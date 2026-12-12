import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { ImagePlus, Loader2, Send, X } from 'lucide-react';
import { MAX_MEMO_IMAGES, type UploadedImageResponse } from '@pocket-note/shared';
import { pasteTaskLink } from '../lib/pasteTaskLink';

interface MemoComposerProps {
  disabled: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  onUploadImage: (file: File) => Promise<UploadedImageResponse>;
  onSubmit: (content: string, images: UploadedImageResponse[]) => Promise<void>;
  onSuccess?: () => void;
}

export function MemoComposer({
  disabled,
  autoFocus = false,
  placeholder = '记点什么...',
  onUploadImage,
  onSubmit,
  onSuccess,
}: MemoComposerProps) {
  const [content, setContent] = useState('');
  const [images, setImages] = useState<UploadedImageResponse[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
    }
  }, [autoFocus]);

  // Auto-grow textarea height smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [content]);

  const handleFiles = async (files: File[]) => {
    if (disabled || files.length === 0) return;
    const remaining = MAX_MEMO_IMAGES - images.length;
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
        setImages((prev) => [...prev, uploaded]);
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
    pasteTaskLink(setContent)(e);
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
    setSubmitting(true);
    setLocalError(null);
    // Clear composer synchronously in the same render as the optimistic memo insert to prevent post-response layout jump
    setContent('');
    setImages([]);
    onSuccess?.();
    try {
      await onSubmit(prevContent.trim(), prevImages);
    } catch (err) {
      setContent(prevContent);
      setImages(prevImages);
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
      <textarea
        ref={textareaRef}
        className="composer-textarea"
        placeholder={disabled ? '离线只读' : placeholder}
        value={content}
        disabled={disabled}
        onChange={(e) => setContent(e.target.value)}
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
                  setImages((prev) => prev.filter((item) => item.id !== img.id))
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
