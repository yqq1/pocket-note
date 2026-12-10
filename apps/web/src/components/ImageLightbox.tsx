import { useRef } from 'react';
import { X } from 'lucide-react';
import { AnimatedOverlay } from './AnimatedOverlay';

interface ImageLightboxProps {
  url: string | null;
  onClose: () => void;
}

export function ImageLightbox({ url, onClose }: ImageLightboxProps) {
  const lastUrlRef = useRef<string | null>(url);
  if (url) lastUrlRef.current = url;
  const displayUrl = url ?? lastUrlRef.current;

  return (
    <AnimatedOverlay
      open={Boolean(url)}
      onClose={onClose}
      variant="lightbox"
      ariaLabel="图片预览"
    >
      <button
        type="button"
        className="lightbox-close"
        aria-label="关闭预览"
        onClick={onClose}
      >
        <X size={22} />
      </button>
      {displayUrl && (
        <img src={displayUrl} alt="原图预览" className="lightbox-img" />
      )}
    </AnimatedOverlay>
  );
}
