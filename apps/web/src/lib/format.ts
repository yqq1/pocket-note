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

export type TextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; label: string; href: string };

// Match either [custom label](https://...) or bare https://... URLs
const LINK_TOKEN_REGEX =
  /\[((?:\\\]|[^\]\r\n])+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`\u4e00-\u9fa5]+)/gi;

export function parseTextWithUrls(text: string): TextSegment[] {
  if (!text) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  LINK_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }

    const mdLabel = match[1];
    const mdHref = match[2];
    const bareUrl = match[3];

    if (mdLabel && mdHref) {
      const cleanLabel = mdLabel.replace(/\\\]/g, ']').trim() || mdHref;
      segments.push({ type: 'link', label: cleanLabel, href: mdHref });
    } else if (bareUrl) {
      // Strip trailing punctuation often attached to URLs in Chinese/English prose
      const trimmed = bareUrl.replace(/[.,;:!?)\]）】》」』]+$/, '');
      const trail = bareUrl.slice(trimmed.length);
      if (trimmed) {
        segments.push({ type: 'link', label: trimmed, href: trimmed });
      }
      if (trail) {
        segments.push({ type: 'text', value: trail });
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}
