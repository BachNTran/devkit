import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
// images are not loaded (self-contained, no network): show their alt text instead
marked.use({
  renderer: {
    image(_href: string, _title: string | null, text: string) {
      return `<span class="fx-md-img">[image: ${esc(text || 'untitled')}]</span>`;
    },
  },
});

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  // links never navigate (the URL hash is the view): keep the text, show the target on hover
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? '';
      if (href) node.setAttribute('title', href);
      node.removeAttribute('href');
      node.removeAttribute('target');
    }
    if (node.tagName === 'IMG') node.remove();
  });
}

const cache = new Map<string, string>();
export function renderMarkdown(src: string): string {
  const hit = cache.get(src);
  if (hit !== undefined) return hit;
  hook();
  const html = DOMPurify.sanitize(marked.parse(src, { async: false }) as string, { USE_PROFILES: { html: true } });
  cache.set(src, html);
  return html;
}
