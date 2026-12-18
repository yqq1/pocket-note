import { useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { AnimatedOverlay } from './AnimatedOverlay';

export interface ImagePreview {
  url: string;
  source: HTMLButtonElement;
}

interface ImageLightboxProps {
  preview: ImagePreview | null;
  onClose: () => void;
}

function PreviewImage({ preview }: Pick<ImageLightboxProps, 'preview'>) {
  const last = useRef(preview);
  const photo = useRef<HTMLImageElement>(null);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<ImagePreview | null>(null);
  const current = preview ?? last.current;

  useLayoutEffect(() => {
    if (preview) last.current = preview;
    const image = photo.current;
    if (!current || !image) return;
    image.style.removeProperty('--thumbnail');
    const { source } = current;
    const thumb = source.querySelector('img');
    if (reduced || !source.isConnected || source.closest('[inert]') ||
        !thumb?.naturalWidth || thumb.src !== image.src || !image.naturalWidth) return;

    const from = thumb.getBoundingClientRect();
    const viewport = source.closest('.memos-scroll')?.getBoundingClientRect();
    const backdrop = image.parentElement!;
    const box = backdrop.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    if (!from.width || !from.height || !image.offsetWidth || !image.offsetHeight ||
        !viewport || x < viewport.left || x > viewport.right || y < viewport.top || y > viewport.bottom ||
        x < box.left || x > box.right || y < box.top || y > box.bottom) return;

    // The full image stays centred even when a transition is reversed mid-flight.
    const scale = Math.min(from.width / image.offsetWidth, from.height / image.offsetHeight);
    const dx = x - box.left - box.width / 2;
    const dy = y - box.top - box.height / 2;
    image.style.setProperty('--thumbnail', `translate(${dx}px, ${dy}px) scale(${scale})`);
    source.classList.add('preview-source');
    backdrop.classList.add('shared-preview');
    return () => {
      source.classList.remove('preview-source');
      backdrop.classList.remove('shared-preview');
    };
  }, [current, preview, reduced]);

  if (!current) return null;
  if (failed === current) return <span className="lightbox-error" role="status">图片加载失败</span>;
  return (
    <img
      ref={photo}
      src={current.url}
      alt="原图预览"
      className="lightbox-img"
      onError={() => setFailed(current)}
    />
  );
}

export function ImageLightbox({ preview, onClose }: ImageLightboxProps) {
  return (
    <AnimatedOverlay
      open={Boolean(preview)}
      onClose={onClose}
      variant="lightbox"
      ariaLabel="图片预览"
    >
      <button type="button" className="lightbox-close" aria-label="关闭预览" onClick={onClose}>
        <X size={22} />
      </button>
      <PreviewImage preview={preview} />
    </AnimatedOverlay>
  );
}
