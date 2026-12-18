import { useLayoutEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';

interface MemoSearchProps {
  value: string;
  onChange: (value: string) => void;
  mobileOpen?: boolean;
  onCollapse?: () => void;
}

export function MemoSearch({ value, onChange, mobileOpen, onCollapse }: MemoSearchProps) {
  const input = useRef<HTMLInputElement>(null);
  const mobile = mobileOpen !== undefined;
  const clear = () => {
    input.current?.focus({ preventScroll: true });
    onChange('');
  };

  useLayoutEffect(() => {
    if (mobileOpen) input.current?.focus({ preventScroll: true });
  }, [mobileOpen]);

  return (
    <div className={mobile ? 'search-box' : 'search-box desktop-only'}>
      <Search size={mobile ? 16 : 15} className="search-box-icon" />
      <input
        ref={input}
        type="search"
        className="search-input"
        placeholder={mobile ? '输入关键词搜索...' : '搜索随手记...'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (value) clear();
          else if (onCollapse) onCollapse();
          else e.currentTarget.blur();
        }}
        aria-label="搜索随手记"
      />
      <button
        type="button"
        className="search-clear"
        aria-label="清空搜索"
        disabled={!value}
        aria-hidden={!value}
        onMouseDown={(e) => e.preventDefault()}
        onClick={clear}
      >
        <X size={mobile ? 14 : 13} />
      </button>
    </div>
  );
}
