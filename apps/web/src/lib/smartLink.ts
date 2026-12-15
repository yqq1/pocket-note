import { isNativeApp } from './platform';

const FIRST_URL_REGEX = /https?:\/\/[^\s<>"'`\u4e00-\u9fa5]+/i;
const TRAILING_PUNCTUATION_REGEX = /[.,;:!?)\]）】》」』]+$/;
const EXPLICIT_MD_LINK_REGEX =
  /\[((?:\\\]|[^\]\r\n])+)\]\((https?:\/\/[^\s)]+)\)/gi;

export type RichTextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; label: string; href: string };

/**
 * Extract the first valid http/https URL from arbitrary mixed clipboard text.
 * Returns null if no valid URL exists.
 */
export function extractFirstHttpUrl(rawText: string): string | null {
  if (!rawText) return null;
  const match = FIRST_URL_REGEX.exec(rawText);
  if (!match) return null;
  const candidate = match[0].replace(TRAILING_PUNCTUATION_REGEX, '');
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Silently read clipboard text and return the first valid http/https URL.
 * Never throws or surfaces errors to the user.
 */
export async function readClipboardFirstUrl(): Promise<string | null> {
  try {
    if (isNativeApp()) {
      const { Clipboard } = await import('@capacitor/clipboard');
      const res = await Clipboard.read();
      return extractFirstHttpUrl(res.value ?? '');
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      return null;
    }
    const text = await navigator.clipboard.readText();
    return extractFirstHttpUrl(text);
  } catch {
    return null;
  }
}

/**
 * Parse explicit `[label](https://...)` markdown links while leaving bare URLs as plain text.
 */
export function parseMarkdownLinks(text: string): RichTextSegment[] {
  if (!text) return [];
  const segments: RichTextSegment[] = [];
  let lastIndex = 0;

  EXPLICIT_MD_LINK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXPLICIT_MD_LINK_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: text.slice(lastIndex, match.index),
      });
    }
    const rawLabel = match[1] ?? '';
    const href = match[2] ?? '';
    const cleanLabel = rawLabel.replace(/\\\]/g, ']');
    if (cleanLabel && href) {
      segments.push({ type: 'link', label: cleanLabel, href });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}

export function encodeLinkMarkdown(label: string, href: string): string {
  const safeLabel = label.replace(/\]/g, '\\]');
  const safeHref = href.replace(/\)/g, '%29');
  return `[${safeLabel}](${safeHref})`;
}

export function createRichLinkSpan(label: string, href: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'rich-inline-link';
  span.dataset.linkHref = href;
  span.title = href;
  span.textContent = label;
  return span;
}

function appendLineSegments(container: Node, lineText: string): void {
  const segments = parseMarkdownLinks(lineText);
  for (const seg of segments) {
    if (seg.type === 'link') {
      container.appendChild(createRichLinkSpan(seg.label, seg.href));
    } else if (seg.value) {
      container.appendChild(document.createTextNode(seg.value));
    }
  }
}

/**
 * Render markdown string into editor DOM so URLs are hidden inside styled inline spans.
 */
export function renderMarkdownToElement(
  root: HTMLElement,
  value: string,
  multiline: boolean,
): void {
  root.innerHTML = '';
  if (!value) return;

  if (!multiline) {
    appendLineSegments(root, value.replace(/\r?\n/g, ' '));
    return;
  }

  const lines = value.split(/\r?\n/);
  if (lines.length === 1) {
    appendLineSegments(root, lines[0] ?? '');
    return;
  }

  for (const line of lines) {
    const div = document.createElement('div');
    if (line.length === 0) {
      div.appendChild(document.createElement('br'));
    } else {
      appendLineSegments(div, line);
    }
    root.appendChild(div);
  }
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'BLOCKQUOTE', 'SECTION']);

function collectInlinePlain(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u200B/g, '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  let out = '';
  node.childNodes.forEach((child) => {
    out += collectInlinePlain(child);
  });
  return out;
}

/**
 * Serialize contenteditable DOM back into plain text + `[label](href)` markdown.
 */
export function serializeRichElement(
  root: HTMLElement,
  multiline: boolean,
): string {
  if (!multiline) {
    const parts: string[] = [];
    const walkSingle = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(
          (node.textContent ?? '').replace(/\u200B/g, '').replace(/\r?\n/g, ' '),
        );
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      const href = el.dataset.linkHref;
      if (el.classList.contains('rich-inline-link') && href) {
        const label = collectInlinePlain(el).replace(/\r?\n/g, ' ');
        if (label) {
          parts.push(encodeLinkMarkdown(label, href));
        }
        return;
      }
      if (el.tagName === 'BR') return;
      el.childNodes.forEach(walkSingle);
    };
    root.childNodes.forEach(walkSingle);
    return parts.join('');
  }

  const lines: string[] = [];
  let current = '';
  let hasInlineInCurrent = false;

  const flushCurrent = () => {
    lines.push(current);
    current = '';
    hasInlineInCurrent = false;
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? '').replace(/\u200B/g, '');
      if (txt.length > 0) {
        current += txt;
        hasInlineInCurrent = true;
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const href = el.dataset.linkHref;
    if (el.classList.contains('rich-inline-link') && href) {
      const label = collectInlinePlain(el).replace(/\r?\n/g, ' ');
      if (label) {
        current += encodeLinkMarkdown(label, href);
        hasInlineInCurrent = true;
      }
      return;
    }

    if (el.tagName === 'BR') {
      // Ignore single <br> placeholder inside an otherwise empty block (e.g. <div><br></div>)
      const parent = el.parentElement;
      const isSoleChildOfBlock =
        parent &&
        parent !== root &&
        BLOCK_TAGS.has(parent.tagName) &&
        parent.childNodes.length === 1;
      const isTrailingRootSentinel =
        parent === root && !el.nextSibling && !hasInlineInCurrent && lines.length === 0;
      if (isSoleChildOfBlock || isTrailingRootSentinel) {
        return;
      }
      // Trailing <br> at the end of a non-empty inline run is Chromium's sentinel unless followed by more nodes
      if (!el.nextSibling && el.previousSibling) {
        return;
      }
      flushCurrent();
      return;
    }

    if (BLOCK_TAGS.has(el.tagName)) {
      if (hasInlineInCurrent) {
        flushCurrent();
      }
      el.childNodes.forEach(walk);
      lines.push(current);
      current = '';
      hasInlineInCurrent = false;
      return;
    }

    el.childNodes.forEach(walk);
  };

  root.childNodes.forEach(walk);
  if (hasInlineInCurrent) {
    lines.push(current);
  }
  return lines.join('\n');
}
