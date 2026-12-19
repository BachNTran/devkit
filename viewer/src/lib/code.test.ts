// Code in the hub (WI-0014/15): file refs, editor links, the small highlighter.
import { describe, expect, it } from 'vitest';
import { editorLink, highlight, splitRef } from './code';

describe('code', () => {
  it('splits a ref into path and line', () => {
    expect(splitRef('src/x.c')).toEqual({ path: 'src/x.c' });
    expect(splitRef('src/x.c:42')).toEqual({ path: 'src/x.c', line: 42 });
    expect(splitRef('src/x.c#L7')).toEqual({ path: 'src/x.c', line: 7 });
  });

  it('builds an editor link only when the editor is configured', () => {
    expect(editorLink({ configured: false })).toBeNull();
    const url = editorLink({ configured: true, url: 'http://h:4478/', root: '/ws/', token: 't' }, 'core/a.c')!;
    const q = new URL(url).searchParams;
    expect(q.get('tkn')).toBe('t');
    expect(q.get('folder')).toBe('/ws');
    expect(JSON.parse(q.get('payload')!)).toEqual([['openFile', 'vscode-remote://h:4478/ws/core/a.c']]);
  });

  it('highlights comments, strings, numbers and keywords, and escapes everything', () => {
    const h = highlight('int x = 0x2A; // <b>\nchar *s = "a";', 'c');
    expect(h).toContain('<span class="tk-kw">int</span>');
    expect(h).toContain('<span class="tk-num">0x2A</span>');
    expect(h).toContain('<span class="tk-com">// &lt;b&gt;</span>');
    expect(h).toContain('<span class="tk-str">&quot;a&quot;</span>'.replace(/&quot;/g, '"'));
    expect(highlight('<a>', 'plain')).toBe('&lt;a&gt;');
  });

  it('a span never crosses a line break', () => {
    const h = highlight('/* one\ntwo */', 'c');
    expect(h.split('\n').every((l) => (l.match(/<span/g) ?? []).length === (l.match(/<\/span>/g) ?? []).length)).toBe(true);
  });
});
