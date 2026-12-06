// A small, safe Markdown subset for model output. Parses to plain data; the renderer builds React nodes
// (never HTML strings), so model output can't inject markup or scripts.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: number; c: Inline[] }
  | { t: 'code'; lang: string | null; v: string; open: boolean }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; start: number; items: Inline[][] }
  | { t: 'quote'; c: Inline[] }
  | { t: 'hr' };

/** Only http(s) and mailto links are kept; anything else (javascript:, data:) is rendered as text. */
export function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.href : null;
  } catch {
    return null;
  }
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => { if (text) { out.push({ t: 'text', v: text }); text = ''; } };
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) { flush(); out.push({ t: 'code', v: s.slice(i + 1, end) }); i = end + 1; continue; }
    }
    if ((ch === '*' || ch === '_') && s[i + 1] === ch) {
      const end = s.indexOf(ch + ch, i + 2);
      if (end > i + 2) { flush(); out.push({ t: 'strong', c: parseInline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    }
    if (ch === '*' || (ch === '_' && (i === 0 || /\W/.test(s[i - 1]!)))) {
      const end = s.indexOf(ch, i + 1);
      if (end > i + 1 && s[i + 1] !== ' ' && s[end - 1] !== ' ') {
        flush(); out.push({ t: 'em', c: parseInline(s.slice(i + 1, end)) }); i = end + 1; continue;
      }
    }
    if (ch === '[') {
      const close = s.indexOf('](', i + 1);
      const end = close > 0 ? s.indexOf(')', close + 2) : -1;
      if (close > 0 && end > close) {
        const href = safeHref(s.slice(close + 2, end).trim());
        if (href) { flush(); out.push({ t: 'link', href, c: parseInline(s.slice(i + 1, close)) }); i = end + 1; continue; }
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) { blocks.push({ t: 'p', c: parseInline(para.join('\n')) }); para = []; }
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      flushPara();
      const marker = fence[1]!;
      const body: string[] = [];
      i++;
      let open = true;
      while (i < lines.length) {
        if (lines[i]!.trim().startsWith(marker)) { open = false; i++; break; }
        body.push(lines[i]!);
        i++;
      }
      blocks.push({ t: 'code', lang: fence[2] || null, v: body.join('\n'), open });
      continue;
    }
    if (!line.trim()) { flushPara(); i++; continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushPara(); blocks.push({ t: 'h', level: h[1]!.length, c: parseInline(h[2]!.trim()) }); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flushPara(); blocks.push({ t: 'hr' }); i++; continue; }
    if (/^\s*>\s?/.test(line)) {
      flushPara();
      const q: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) { q.push(lines[i]!.replace(/^\s*>\s?/, '')); i++; }
      blocks.push({ t: 'quote', c: parseInline(q.join('\n')) });
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/;
    const ol = /^\s*(\d{1,9})[.)]\s+(.*)$/;
    if (ul.test(line)) {
      flushPara();
      const items: Inline[][] = [];
      while (i < lines.length && ul.test(lines[i]!)) { items.push(parseInline(ul.exec(lines[i]!)![1]!)); i++; }
      blocks.push({ t: 'ul', items });
      continue;
    }
    const olm = ol.exec(line);
    if (olm) {
      flushPara();
      const items: Inline[][] = [];
      while (i < lines.length && ol.test(lines[i]!)) { items.push(parseInline(ol.exec(lines[i]!)![2]!)); i++; }
      blocks.push({ t: 'ol', start: Number(olm[1]), items });
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return blocks;
}
