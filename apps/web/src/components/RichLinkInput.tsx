import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { Link2 } from 'lucide-react';
import {
  createRichLinkSpan,
  extractFirstHttpUrl,
  readClipboardFirstUrl,
  renderMarkdownToElement,
  serializeRichElement,
} from '../lib/smartLink';

export interface RichLinkInputHandle {
  focus: () => void;
  applySmartPaste: () => Promise<void>;
  hasSelection: () => boolean;
}

interface RichLinkInputProps {
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  inlineSmartPasteButton?: boolean;
  onPasteImages?: (files: File[]) => void;
  onSubmitShortcut?: () => void;
  onEscape?: () => void;
  onSelectionChange?: (hasSelection: boolean) => void;
}

function closestRichLink(node: Node | null): HTMLSpanElement | null {
  let cur: Node | null = node;
  while (cur) {
    if (
      cur instanceof HTMLSpanElement &&
      cur.classList.contains('rich-inline-link')
    ) {
      return cur;
    }
    cur = cur.parentNode;
  }
  return null;
}

function isRangeValidForLink(range: Range, root: HTMLElement): boolean {
  if (range.collapsed) return false;
  if (!root.contains(range.commonAncestorContainer)) return false;
  const raw = range.toString();
  if (!raw.trim() || /[\r\n]/.test(raw)) return false;
  return true;
}

function placeCaretAfter(node: Node): void {
  const sel = window.getSelection();
  if (!sel) return;

  const next = node.nextSibling;
  const range = document.createRange();
  if (next && next.nodeType === Node.TEXT_NODE) {
    const txt = next.textContent ?? '';
    const offset = txt.startsWith('\u200B') ? 1 : 0;
    range.setStart(next, offset);
  } else {
    const spacer = document.createTextNode('\u200B');
    node.parentNode?.insertBefore(spacer, next);
    range.setStart(spacer, 1);
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

export const RichLinkInput = forwardRef<
  RichLinkInputHandle,
  RichLinkInputProps
>(function RichLinkInput(
  {
    value,
    onChange,
    multiline = false,
    disabled = false,
    autoFocus = false,
    placeholder = '',
    className = '',
    ariaLabel,
    inlineSmartPasteButton = false,
    onPasteImages,
    onSubmitShortcut,
    onEscape,
    onSelectionChange,
  },
  ref,
) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSyncedValueRef = useRef<string | null>(null);
  const composingRef = useRef(false);
  const savedRangeRef = useRef<Range | null>(null);
  const hasSelectionRef = useRef(false);
  const [hasSelectionState, setHasSelectionState] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const setHasSelection = useCallback((next: boolean) => {
    if (hasSelectionRef.current !== next) {
      hasSelectionRef.current = next;
      setHasSelectionState(next);
      onSelectionChangeRef.current?.(next);
    }
  }, []);

  const syncSelectionState = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;

    if (isRangeValidForLink(range, root)) {
      savedRangeRef.current = range.cloneRange();
      setHasSelection(true);
    } else if (document.activeElement === root) {
      savedRangeRef.current = null;
      setHasSelection(false);
    }
  }, [setHasSelection]);

  // Initial mount & external controlled value updates
  useLayoutEffect(() => {
    const root = editorRef.current;
    if (!root || composingRef.current) return;
    if (lastSyncedValueRef.current === value) return;
    lastSyncedValueRef.current = value;
    renderMarkdownToElement(root, value, multiline);
    savedRangeRef.current = null;
    setHasSelection(false);
  }, [value, multiline, setHasSelection]);

  useEffect(() => {
    if (autoFocus && !disabled) {
      editorRef.current?.focus();
    }
  }, [autoFocus, disabled]);

  useEffect(() => {
    document.addEventListener('selectionchange', syncSelectionState);
    return () => {
      document.removeEventListener('selectionchange', syncSelectionState);
    };
  }, [syncSelectionState]);

  const cleanEmptyEditorArtifacts = useCallback((root: HTMLElement) => {
    // Strip stale empty link spans and single trailing BR left after deleting all content
    root.querySelectorAll('.rich-inline-link').forEach((node) => {
      const txt = (node.textContent ?? '').replace(/\u200B/g, '');
      if (!txt) {
        node.remove();
      }
    });

    // Unstick trailing whitespace typed inside a link span so typing after a space exits link style
    const sel = window.getSelection();
    const activeSpan =
      sel && sel.rangeCount > 0 ? closestRichLink(sel.anchorNode) : null;
    if (activeSpan && sel && sel.isCollapsed) {
      const raw = activeSpan.textContent ?? '';
      const trailingSpace = raw.match(/(\s+)$/);
      if (
        trailingSpace &&
        trailingSpace[1] &&
        sel.anchorOffset >= raw.length - trailingSpace[1].length
      ) {
        const cleanText = raw.slice(0, raw.length - trailingSpace[1].length);
        if (!cleanText) {
          const textNode = document.createTextNode(raw);
          activeSpan.replaceWith(textNode);
          if (sel) {
            const r = document.createRange();
            r.setStart(textNode, textNode.length);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        } else {
          activeSpan.textContent = cleanText;
          const afterText = document.createTextNode(trailingSpace[1]);
          activeSpan.parentNode?.insertBefore(afterText, activeSpan.nextSibling);
          if (sel) {
            const r = document.createRange();
            r.setStart(afterText, afterText.length);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        }
      }
    }

    const serialized = serializeRichElement(root, multiline);
    if (serialized === '' && root.innerHTML !== '') {
      root.innerHTML = '';
    }
    return serialized;
  }, [multiline]);

  const emitInputChange = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const serialized = cleanEmptyEditorArtifacts(root);
    lastSyncedValueRef.current = serialized;
    onChangeRef.current(serialized);
  }, [cleanEmptyEditorArtifacts]);

  const embedUrlIntoRange = useCallback(
    (range: Range, url: string): boolean => {
      const root = editorRef.current;
      if (!root || !isRangeValidForLink(range, root)) return false;

      const startLink = closestRichLink(range.startContainer);
      const endLink = closestRichLink(range.endContainer);

      // Selecting inside a single existing link updates its href cleanly in place
      if (startLink && startLink === endLink) {
        startLink.dataset.linkHref = url;
        startLink.title = url;
        placeCaretAfter(startLink);
        const serialized = serializeRichElement(root, multiline);
        lastSyncedValueRef.current = serialized;
        onChangeRef.current(serialized);
        savedRangeRef.current = null;
        setHasSelection(false);
        return true;
      }

      const raw = range.toString();
      const trimmed = raw.trim();
      if (!trimmed) return false;

      // Trim leading/trailing whitespace on single-text-node selections
      if (
        range.startContainer === range.endContainer &&
        range.startContainer.nodeType === Node.TEXT_NODE
      ) {
        const textNode = range.startContainer as Text;
        const lead = raw.indexOf(trimmed);
        const origStart = range.startOffset;
        range.setStart(textNode, origStart + lead);
        range.setEnd(textNode, origStart + lead + trimmed.length);
      }

      const extracted = range.extractContents();
      const label = (extracted.textContent ?? '').replace(/\u200B/g, '').trim();
      if (!label) return false;

      const span = createRichLinkSpan(label, url);
      range.insertNode(span);
      placeCaretAfter(span);

      const serialized = serializeRichElement(root, multiline);
      lastSyncedValueRef.current = serialized;
      onChangeRef.current(serialized);
      savedRangeRef.current = null;
      setHasSelection(false);
      return true;
    },
    [multiline, setHasSelection],
  );

  const getActiveValidRange = useCallback((): Range | null => {
    const root = editorRef.current;
    if (!root) return null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const live = sel.getRangeAt(0);
      if (isRangeValidForLink(live, root)) {
        return live.cloneRange();
      }
    }
    const cached = savedRangeRef.current;
    if (cached && isRangeValidForLink(cached, root)) {
      return cached.cloneRange();
    }
    return null;
  }, []);

  const applySmartPaste = useCallback(async () => {
    if (disabled) return;
    const range = getActiveValidRange();
    if (!range) return;
    const url = await readClipboardFirstUrl();
    if (!url) return;
    embedUrlIntoRange(range, url);
  }, [disabled, embedUrlIntoRange, getActiveValidRange]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editorRef.current?.focus(),
      applySmartPaste,
      hasSelection: () => Boolean(getActiveValidRange()),
    }),
    [applySmartPaste, getActiveValidRange],
  );

  const insertPlainTextAtRange = useCallback(
    (range: Range, text: string) => {
      const root = editorRef.current;
      if (!root) return;
      const clean = multiline ? text : text.replace(/\r?\n+/g, ' ');
      range.deleteContents();

      if (!multiline || !clean.includes('\n')) {
        const node = document.createTextNode(clean);
        range.insertNode(node);
        const sel = window.getSelection();
        if (sel) {
          const next = document.createRange();
          next.setStart(node, node.length);
          next.collapse(true);
          sel.removeAllRanges();
          sel.addRange(next);
        }
      } else {
        const lines = clean.split(/\r?\n/);
        const frag = document.createDocumentFragment();
        let lastNode: Node | null = null;
        for (let idx = 0; idx < lines.length; idx++) {
          const line = lines[idx] ?? '';
          if (idx > 0) {
            const br = document.createElement('br');
            frag.appendChild(br);
            lastNode = br;
          }
          if (line.length > 0) {
            const txt = document.createTextNode(line);
            frag.appendChild(txt);
            lastNode = txt;
          }
        }
        range.insertNode(frag);
        const sel = window.getSelection();
        if (sel && lastNode) {
          const next = document.createRange();
          if (lastNode.nodeType === Node.TEXT_NODE) {
            next.setStart(lastNode, (lastNode as Text).length);
          } else {
            next.setStartAfter(lastNode);
          }
          next.collapse(true);
          sel.removeAllRanges();
          sel.addRange(next);
        }
      }
      emitInputChange();
    },
    [emitInputChange, multiline],
  );

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;

    if (onPasteImages) {
      const items = Array.from(e.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imageFiles.length > 0) {
        e.preventDefault();
        onPasteImages(imageFiles);
        return;
      }
    }

    const plain = e.clipboardData.getData('text/plain');
    if (!plain) return;

    e.preventDefault();
    const sel = window.getSelection();
    const root = editorRef.current;
    if (!root || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);

    if (isRangeValidForLink(range, root)) {
      const url = extractFirstHttpUrl(plain);
      if (url && embedUrlIntoRange(range.cloneRange(), url)) {
        return;
      }
    }

    insertPlainTextAtRange(range, plain);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      onEscape?.();
      return;
    }
    if (multiline) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        onSubmitShortcut?.();
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.nativeEvent.isComposing && !composingRef.current) {
        onSubmitShortcut?.();
      }
    }
  };

  const field = (
    <div
      ref={editorRef}
      className={`rich-input-field ${multiline ? 'multiline' : 'single-line'} ${inlineSmartPasteButton ? 'with-inline-action' : ''} ${className}`}
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={multiline}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      data-placeholder={placeholder}
      tabIndex={disabled ? -1 : 0}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={() => {
        composingRef.current = false;
        emitInputChange();
        syncSelectionState();
      }}
      onInput={() => {
        if (!composingRef.current) {
          emitInputChange();
        }
      }}
      onPaste={handlePaste}
      onKeyDown={handleKeyDown}
      onKeyUp={syncSelectionState}
      onMouseUp={syncSelectionState}
      onTouchEnd={syncSelectionState}
    />
  );

  if (!inlineSmartPasteButton) {
    return field;
  }

  return (
    <div className={`rich-input-wrap ${disabled ? 'disabled' : ''}`}>
      {field}
      {!disabled && (
        <button
          type="button"
          className={`rich-input-inline-btn ${hasSelectionState ? 'has-selection' : ''}`}
          title="选中文字后点击，自动嵌入剪贴板链接"
          aria-label="智能粘贴链接"
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void applySmartPaste()}
        >
          <Link2 size={15} />
        </button>
      )}
    </div>
  );
});
