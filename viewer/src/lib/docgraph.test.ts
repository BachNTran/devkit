import { describe, expect, it } from 'vitest';
import { linkTargets } from './docgraph';

describe('doc links', () => {
  it('resolves relative markdown links, drops urls and anchors', () => {
    const md = '[a](b.md) [c](../x/c.md#top) [d](https://e.com/f.md) [g](/root.md) [h](#here) [i](./sub/i.md "t")';
    expect(linkTargets('core/docs/a.md', md)).toEqual(['core/docs/b.md', 'core/x/c.md', 'root.md', 'core/docs/sub/i.md']);
  });
});
