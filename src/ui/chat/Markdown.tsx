import { memo, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from './mdParse';
import { IconButton, copyText, useFeedback } from '../kit';

function renderInline(nodes: Inline[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.t) {
      case 'text': return n.v;
      case 'code': return <code key={k} className="inline-code">{n.v}</code>;
      case 'strong': return <strong key={k}>{renderInline(n.c, k)}</strong>;
      case 'em': return <em key={k}>{renderInline(n.c, k)}</em>;
      case 'link': return <a key={k} href={n.href} target="_blank" rel="noopener noreferrer">{renderInline(n.c, k)}</a>;
    }
  });
}

function CodeBlock({ block }: { block: Extract<Block, { t: 'code' }> }) {
  const { toast } = useFeedback();
  return (
    <div className="codeblock">
      {block.lang && <span className="lang">{block.lang}</span>}
      <IconButton icon="copy" label="Copy code" size={16} onClick={async () => toast((await copyText(block.v)) ? 'Code copied' : 'Couldn’t copy')} />
      <pre><code>{block.v}</code></pre>
    </div>
  );
}

function renderBlock(b: Block, i: number): ReactNode {
  switch (b.t) {
    case 'p': return <p key={i} style={{ whiteSpace: 'pre-wrap' }}>{renderInline(b.c)}</p>;
    case 'h': {
      const size = b.level <= 1 ? 19 : b.level === 2 ? 17 : 15;
      return <p key={i} role="heading" aria-level={b.level} style={{ fontWeight: 700, fontSize: size, margin: '0.4em 0 0.2em' }}>{renderInline(b.c)}</p>;
    }
    case 'code': return <CodeBlock key={i} block={b} />;
    case 'ul': return <ul key={i} style={{ margin: '0.3em 0', paddingLeft: 22 }}>{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ul>;
    case 'ol': return <ol key={i} start={b.start} style={{ margin: '0.3em 0', paddingLeft: 24 }}>{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ol>;
    case 'quote': return <blockquote key={i} className="reasoning" style={{ margin: '0.4em 0' }}>{renderInline(b.c)}</blockquote>;
    case 'hr': return <hr key={i} style={{ border: 0, borderTop: '1px solid var(--line)', margin: '0.8em 0' }} />;
  }
}

/** Renders model output as React nodes (no HTML injection possible). */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <>{blocks.map(renderBlock)}</>;
});
