export function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;

  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hhmm}`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export interface TextSegment {
  type: 'text' | 'url';
  value: string;
}

const URL_REGEX = /(https?:\/\/[^\s<>"'`\u4e00-\u9fa5]+)/g;

export function parseTextWithUrls(text: string): TextSegment[] {
  if (!text) return [];
  const parts = text.split(URL_REGEX);
  const segments: TextSegment[] = [];
  for (let i = 0; i < parts.length; i++) {
    const value = parts[i];
    if (!value) continue;
    if (i % 2 === 1) {
      // Strip trailing punctuation often attached to URLs in Chinese/English prose
      const trimmed = value.replace(/[.,;:!?)\]）】》」』]+$/, '');
      const trail = value.slice(trimmed.length);
      if (trimmed) {
        segments.push({ type: 'url', value: trimmed });
      }
      if (trail) {
        segments.push({ type: 'text', value: trail });
      }
    } else {
      segments.push({ type: 'text', value });
    }
  }
  return segments;
}
