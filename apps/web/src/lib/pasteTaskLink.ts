import type { ClipboardEvent } from 'react';

export function pasteTaskLink(setValue: (value: string) => void) {
  return (event: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const { selectionStart: start, selectionEnd: end, value } = field;
    if (start === null || end === null || start === end) return;

    const selection = value.slice(start, end);
    const label = selection.trim();
    const url = event.clipboardData.getData('text/plain').trim();
    if (!label || /[\r\n]/.test(selection) || !/^https?:\/\/\S+$/i.test(url)) return;
    try {
      new URL(url);
    } catch {
      return;
    }

    event.preventDefault();
    const href = url.replace(/\)/g, '%29');
    const from = start + selection.indexOf(label);
    const to = from + label.length;
    const existing = value[from - 1] === '[' && value.slice(to).match(/^\]\(https?:\/\/[^\s)]+\)/i);
    if (existing) {
      field.setRangeText(`](${href})`, to, to + existing[0].length, 'end');
    } else {
      const escaped = label.replace(/\]/g, '\\]');
      field.setRangeText(`[${escaped}](${href})`, from, to, 'end');
    }
    setValue(field.value);
  };
}
