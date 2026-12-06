import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, safeHref } from './mdParse';

describe('markdown', () => {
  it('splits fenced code, including an unterminated fence while streaming', () => {
    expect(parseMarkdown('Intro\n```ts\nlet x = 1\n```\nOutro')).toEqual([
      { t: 'p', c: [{ t: 'text', v: 'Intro' }] },
      { t: 'code', lang: 'ts', v: 'let x = 1', open: false },
      { t: 'p', c: [{ t: 'text', v: 'Outro' }] },
    ]);
    expect(parseMarkdown('Here:\n```\nprint(1)').at(-1)).toEqual({ t: 'code', lang: null, v: 'print(1)', open: true });
  });

  it('parses lists, headings and inline styles', () => {
    const b = parseMarkdown('# Title\n- **bold** item\n- `code`\n\n2. two\n3. three');
    expect(b[0]).toEqual({ t: 'h', level: 1, c: [{ t: 'text', v: 'Title' }] });
    expect(b[1]).toEqual({ t: 'ul', items: [[{ t: 'strong', c: [{ t: 'text', v: 'bold' }] }, { t: 'text', v: ' item' }], [{ t: 'code', v: 'code' }]] });
    expect(b[2]).toMatchObject({ t: 'ol', start: 2 });
  });

  it('never produces unsafe links', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<script>')).toBeNull();
    expect(parseInline('[x](javascript:alert(1))')).toEqual([{ t: 'text', v: '[x](javascript:alert(1))' }]);
    expect(parseInline('[docs](https://example.com/a)')).toEqual([{ t: 'link', href: 'https://example.com/a', c: [{ t: 'text', v: 'docs' }] }]);
  });

  it('keeps markup-looking text as text', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ t: 'text', v: '<img src=x onerror=alert(1)>' }]);
    expect(parseInline('a * b * c')).toEqual([{ t: 'text', v: 'a * b * c' }]);
    expect(parseInline('snake_case_name')).toEqual([{ t: 'text', v: 'snake_case_name' }]);
  });
});
