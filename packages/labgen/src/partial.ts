/**
 * Tolerant parser for JSON that is still being written. It finds the longest prefix that ends on a complete
 * value (or inside a string value, which is closed early), closes every open object and array, and parses the
 * result. Keys whose value has not started yet are left out.
 */

export interface PartialJson {
  value: unknown;
  /** True when the text held one complete JSON value. */
  complete: boolean;
  /** The top-level key being written when the text ended (its value may be incomplete). */
  lastKey?: string;
}

type Frame = { kind: '{' | '['; expect: 'key' | 'colon' | 'value' | 'comma' };

const closers = (stack: Frame[]) =>
  stack
    .map((f) => (f.kind === '{' ? '}' : ']'))
    .reverse()
    .join('');

const WS = /\s/;

export function parsePartialJson(input: string): PartialJson | undefined {
  const start = input.indexOf('{');
  if (start < 0) return undefined;
  const text = input.slice(start);
  const stack: Frame[] = [];
  let best: string | undefined;
  let lastKey: string | undefined;
  let complete = false;
  let i = 0;

  const checkpoint = (cut: number) => {
    best = text.slice(0, cut) + closers(stack);
  };
  /** Mark the value that just ended at `end` as complete in its parent. */
  const valueDone = (end: number) => {
    const top = stack[stack.length - 1];
    if (!top) {
      complete = true;
      best = text.slice(0, end);
      return;
    }
    top.expect = 'comma';
    checkpoint(end);
  };
  /** Scan a string starting at the opening quote; returns the index after the closing quote, or -1. */
  const scanString = (from: number): number => {
    let j = from + 1;
    while (j < text.length) {
      const c = text[j];
      if (c === '\\') j += 2;
      else if (c === '"') return j + 1;
      else j++;
    }
    return -1;
  };

  outer: while (i < text.length && !complete) {
    const c = text[i]!;
    if (WS.test(c)) {
      i++;
      continue;
    }
    const top = stack[stack.length - 1];
    if (!top) {
      if (c === '{' || c === '[') {
        stack.push({ kind: c, expect: c === '{' ? 'key' : 'value' });
        checkpoint(i + 1);
        i++;
        continue;
      }
      break; // trailing text after the root value
    }

    if (top.kind === '{' && top.expect === 'key') {
      if (c === '}') {
        stack.pop();
        i++;
        valueDone(i);
        continue;
      }
      if (c !== '"') break;
      const end = scanString(i);
      if (end < 0) break;
      if (stack.length === 1) {
        try {
          lastKey = JSON.parse(text.slice(i, end)) as string;
        } catch {
          break;
        }
      }
      top.expect = 'colon';
      i = end;
      continue;
    }
    if (top.expect === 'colon') {
      if (c !== ':') break;
      top.expect = 'value';
      i++;
      continue;
    }
    if (top.expect === 'comma') {
      if (c === ',') {
        top.expect = top.kind === '{' ? 'key' : 'value';
        i++;
        continue;
      }
      if ((c === '}' && top.kind === '{') || (c === ']' && top.kind === '[')) {
        stack.pop();
        i++;
        valueDone(i);
        continue;
      }
      break;
    }
    // expect === 'value'
    if (c === ']' && top.kind === '[') {
      stack.pop();
      i++;
      valueDone(i);
      continue;
    }
    if (c === '{' || c === '[') {
      top.expect = 'comma';
      stack.push({ kind: c, expect: c === '{' ? 'key' : 'value' });
      i++;
      checkpoint(i);
      continue;
    }
    if (c === '"') {
      const end = scanString(i);
      if (end < 0) {
        // Close the unfinished string, dropping a half-written escape sequence.
        let body = text.slice(i);
        body = body.replace(/\\u[0-9a-fA-F]{0,3}$/, '');
        const slashes = /\\+$/.exec(body)?.[0].length ?? 0;
        if (slashes % 2 === 1) body = body.slice(0, -1);
        top.expect = 'comma';
        best = text.slice(0, i) + body + '"' + closers(stack);
        break outer;
      }
      i = end;
      valueDone(i);
      continue;
    }
    const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
    if (!m) break;
    const end = i + m[0].length;
    if (end >= text.length) break; // a number may still be growing
    i = end;
    valueDone(i);
  }

  if (best === undefined) return undefined;
  try {
    const out: PartialJson = { value: JSON.parse(best), complete };
    if (lastKey !== undefined) out.lastKey = lastKey;
    return out;
  } catch {
    return undefined;
  }
}
