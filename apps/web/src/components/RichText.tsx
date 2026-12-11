import { Link2 } from 'lucide-react';
import { parseTextWithUrls } from '../lib/format';

interface RichTextProps {
  text: string;
}

export function RichText({ text }: RichTextProps) {
  const segments = parseTextWithUrls(text);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.type === 'link' ? (
          <a
            key={idx}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="link-chip"
            title={seg.href}
            data-no-drag="true"
            onClick={(e) => e.stopPropagation()}
          >
            <Link2 size={12} className="link-chip-icon" aria-hidden="true" />
            <span>{seg.label}</span>
          </a>
        ) : (
          <span key={idx}>{seg.value}</span>
        ),
      )}
    </>
  );
}
