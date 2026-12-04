/**
 * A small, safe Markdown renderer for experiment content: headings, paragraphs, lists (nested by
 * indentation), emphasis, inline code, tables and http(s) links. Raw HTML is never interpreted: it
 * is shown as the literal text it is, because everything becomes React text nodes.
 */
import type { ReactNode } from 'react';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] };

export type Block =
  | { t: 'heading'; level: number; c: Inline[] }
  | { t: 'para'; c: Inline[] }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'table'; head: Inline[][]; align: Array<'left' | 'right' | 'center' | undefined>; rows: Inline[][][] }
  | { t: 'code'; v: string }
  | { t: 'rule' };

const INLINE_RULES: Array<{ re: RegExp; make: (m: RegExpExecArray) => Inline | undefined }> = [
  { re: /\\([\\`*_[\]()#|+\-.!])/, make: (m) => ({ t: 'text', v: m[1]! }) },
  { re: /`([^`]+)`/, make: (m) => ({ t: 'code', v: m[1]! }) },
  { re: /\*\*(?=\S)([\s\S]+?)\*\*/, make: (m) => ({ t: 'strong', c: parseInline(m[1]!) }) },
  { re: /__(?=\S)([\s\S]+?)__/, make: (m) => ({ t: 'strong', c: parseInline(m[1]!) }) },
  { re: /\*(?=\S)([^*]+?)\*/, make: (m) => ({ t: 'em', c: parseInline(m[1]!) }) },
  { re: /(?<![\w])_(?=\S)([^_]+?)_(?![\w])/, make: (m) => ({ t: 'em', c: parseInline(m[1]!) }) },
  {
    re: /\[([^\]]+)\]\(([^)\s]+)\)/,
    make: (m) => (/^https?:\/\//i.test(m[2]!) ? { t: 'link', href: m[2]!, c: parseInline(m[1]!) } : { t: 'text', v: m[1]! }),
  },
];

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let rest = src;
  const text = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === 'text') last.v += v;
    else out.push({ t: 'text', v });
  };
  while (rest) {
    let best: { m: RegExpExecArray; make: (m: RegExpExecArray) => Inline | undefined } | undefined;
    for (const r of INLINE_RULES) {
      const m = r.re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { m, make: r.make };
    }
    if (!best) {
      text(rest);
      break;
    }
    text(rest.slice(0, best.m.index));
    const node = best.make(best.m);
    if (node?.t === 'text') text(node.v);
    else if (node) out.push(node);
    rest = rest.slice(best.m.index + best.m[0].length);
  }
  return out;
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

const indentOf = (line: string) => line.match(/^\s*/)![0].replace(/\t/g, '    ').length;

export function parseMarkdown(src: string): Block[] {
  return parseBlocks(src.replace(/\r\n?/g, '\n').split('\n'));
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      blocks.push({ t: 'code', v: body.join('\n') });
      continue;
    }
    const h = HEADING_RE.exec(line);
    if (h) {
      blocks.push({ t: 'heading', level: h[1]!.length, c: parseInline(h[2]!) });
      i++;
      continue;
    }
    if (RULE_RE.test(line)) {
      blocks.push({ t: 'rule' });
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1]!)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]!).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : undefined,
      );
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        const cells = splitRow(lines[i++]!);
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')));
      }
      blocks.push({ t: 'table', head: head.map(parseInline), align, rows });
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li) {
      const base = indentOf(line);
      const ordered = /\d/.test(li[2]!);
      const items: string[][] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        const m = LIST_RE.exec(l);
        if (m && indentOf(l) === base && /\d/.test(m[2]!) === ordered) {
          items.push([m[3]!]);
          i++;
        } else if (l.trim() && (indentOf(l) > base || (!m && !HEADING_RE.test(l) && items.length && lines[i - 1]!.trim()))) {
          // Continuation or nested content: keep it, relative to the item's text.
          items[items.length - 1]!.push(indentOf(l) > base ? l.slice(Math.min(indentOf(l), base + 2)) : l.trim());
          i++;
        } else if (!l.trim() && i + 1 < lines.length && indentOf(lines[i + 1]!) > base && lines[i + 1]!.trim()) {
          items[items.length - 1]!.push('');
          i++;
        } else break;
      }
      blocks.push({ t: 'list', ordered, start: ordered ? parseInt(li[2]!, 10) : 1, items: items.map(listItem) });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !HEADING_RE.test(lines[i]!) && !LIST_RE.test(lines[i]!) && !/^\s*```/.test(lines[i]!)) {
      if (para.length && lines[i]!.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1]!)) break;
      para.push(lines[i++]!.trim());
    }
    blocks.push({ t: 'para', c: parseInline(para.join(' ')) });
  }
  return blocks;
}

/** An item's first line is inline text; anything indented under it is parsed as nested blocks. */
function listItem(lines: string[]): Block[] {
  const [first, ...rest] = lines;
  const lead: string[] = [first!];
  let k = 0;
  while (k < rest.length && rest[k]!.trim() && !LIST_RE.test(rest[k]!)) lead.push(rest[k++]!.trim());
  const out: Block[] = [{ t: 'para', c: parseInline(lead.join(' ')) }];
  if (k < rest.length) out.push(...parseBlocks(rest.slice(k)));
  return out;
}

function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return n.v;
      case 'code':
        return <code key={i}>{n.v}</code>;
      case 'strong':
        return <strong key={i}>{renderInline(n.c)}</strong>;
      case 'em':
        return <em key={i}>{renderInline(n.c)}</em>;
      case 'link':
        return (
          <a key={i} href={n.href} rel="noopener noreferrer" target="_blank">
            {renderInline(n.c)}
          </a>
        );
    }
  });
}

function renderBlock(b: Block, key: number, shift: number, tight = false): ReactNode {
  switch (b.t) {
    case 'heading': {
      const Tag = `h${Math.min(6, b.level + shift)}` as 'h2';
      return <Tag key={key}>{renderInline(b.c)}</Tag>;
    }
    case 'para':
      return tight ? <span key={key}>{renderInline(b.c)}</span> : <p key={key}>{renderInline(b.c)}</p>;
    case 'list': {
      const items = b.items.map((item, k) => <li key={k}>{item.map((x, j) => renderBlock(x, j, shift, j === 0))}</li>);
      return b.ordered ? (
        <ol key={key} start={b.start === 1 ? undefined : b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table':
      return (
        <table key={key}>
          <thead>
            <tr>
              {b.head.map((c, k) => (
                <th key={k} scope="col" style={{ textAlign: b.align[k] }}>
                  {renderInline(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, k) => (
              <tr key={k}>
                {r.map((c, j) => (
                  <td key={j} style={{ textAlign: b.align[j] }}>
                    {renderInline(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'code':
      return (
        <pre key={key}>
          <code>{b.v}</code>
        </pre>
      );
    case 'rule':
      return <hr key={key} />;
  }
}

/** Render Markdown as React elements. `headingShift` demotes headings (1 makes `#` an h2). */
export function Markdown({ source, headingShift = 1, className }: { source: string; headingShift?: number; className?: string }) {
  return <div className={className}>{parseMarkdown(source).map((b, i) => renderBlock(b, i, headingShift))}</div>;
}
