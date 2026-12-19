const BOUNDARY = /[\s._#:/-]/;

/** Word-start subsequence: "dsht" ~ "drv.sht3x", "rgl" ~ "RGB LED". Returns -1 if no match. */
function initials(token: string, t: string): number {
  let ti = 0;
  let s = 0;
  for (let qi = 0; qi < token.length; qi++) {
    const ch = token[qi];
    let found = -1;
    // prefer continuing the current word, else jump to the next word start with that char
    if (ti < t.length && t[ti] === ch && qi > 0) found = ti;
    else {
      for (let j = ti; j < t.length; j++) {
        if (t[j] === ch && (j === 0 || BOUNDARY.test(t[j - 1]))) {
          found = j;
          break;
        }
      }
    }
    if (found < 0) return -1;
    s += found === ti ? 8 : 5;
    ti = found + 1;
  }
  return s;
}

/**
 * Score `text` against `query`. Every space-separated token must match, either as a
 * substring (best, more if at a word start) or as word-start initials. -1 = no match.
 */
export function score(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const t = text.toLowerCase();
  const whole = t.indexOf(q);
  if (whole >= 0) return 1000 - whole * 2 + (whole === 0 || BOUNDARY.test(t[whole - 1]) ? 200 : 0) - t.length * 0.2;
  let total = 0;
  for (const tok of q.split(/\s+/)) {
    const i = t.indexOf(tok);
    if (i >= 0) {
      total += 100 + tok.length * 10 + (i === 0 || BOUNDARY.test(t[i - 1]) ? 40 : 0);
      continue;
    }
    const s = initials(tok, t);
    if (s < 0) return -1;
    total += s;
  }
  return total - t.length * 0.2;
}
