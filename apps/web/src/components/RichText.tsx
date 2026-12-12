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
            title={seg.href}
            data-no-drag="true"
            onClick={(e) => e.stopPropagation()}
          >
            {seg.label}
          </a>
        ) : (
          <span key={idx}>{seg.value}</span>
        ),
      )}
    </>
  );
}
