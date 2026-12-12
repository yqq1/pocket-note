import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export function ExpandableText({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);

  useLayoutEffect(() => {
    const el = content.current;
    if (!el || expanded) return;
    const measure = () => setOverflow(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, expanded]);

  return (
    <>
      <div ref={content} className={expanded ? undefined : 'text-preview'}>
        {children}
      </div>
      {(expanded || overflow) && (
        <button
          type="button"
          className="link-btn text-preview-toggle"
          data-no-drag="true"
          aria-expanded={expanded}
          onClick={(event) => {
            event.stopPropagation();
            setExpanded(!expanded);
          }}
        >
          {expanded ? '收起' : '展开全文'}
        </button>
      )}
    </>
  );
}
