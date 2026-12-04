// Live dimension check for the model expression field. Parses the safe expression grammar
// (numbers, symbols, + - * / ^, pi, sqrt, sin, cos, exp, log, abs) and propagates dimensions.
// It never evaluates anything; the compiler remains the authority, this is instant feedback.

export type Dim = Record<string, number>;

type Node =
  | { t: 'num'; v: number }
  | { t: 'sym'; name: string }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { t: 'call'; fn: string; a: Node };

const FUNCS = new Set(['sqrt', 'sin', 'cos', 'exp', 'log', 'abs']);

export function parseExpression(src: string): Node {
  const toks = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|[-+*/^()]|\S/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const eat = (t?: string) => {
    const tok = toks[i++];
    if (t !== undefined && tok !== t) throw new Error(tok === undefined ? `Expected "${t}" at the end` : `Expected "${t}" but found "${tok}"`);
    return tok;
  };
  const expr = (): Node => {
    let n = term();
    while (peek() === '+' || peek() === '-') n = { t: 'bin', op: eat() as '+' | '-', a: n, b: term() };
    return n;
  };
  const term = (): Node => {
    let n = unary();
    while (peek() === '*' || peek() === '/') n = { t: 'bin', op: eat() as '*' | '/', a: n, b: unary() };
    return n;
  };
  const unary = (): Node => (peek() === '-' ? (eat(), { t: 'neg', a: unary() }) : peek() === '+' ? (eat(), unary()) : power());
  const power = (): Node => {
    const base = atom();
    return peek() === '^' ? (eat(), { t: 'bin', op: '^', a: base, b: unary() }) : base;
  };
  const atom = (): Node => {
    const tok = eat();
    if (tok === undefined) throw new Error('Expression ends too early');
    if (tok === '(') {
      const n = expr();
      eat(')');
      return n;
    }
    if (/^[\d.]/.test(tok)) return { t: 'num', v: Number(tok) };
    if (/^[A-Za-z_]/.test(tok)) {
      if (FUNCS.has(tok)) {
        eat('(');
        const a = expr();
        eat(')');
        return { t: 'call', fn: tok, a };
      }
      return { t: 'sym', name: tok };
    }
    throw new Error(`"${tok}" is not allowed in a model`);
  };
  const tree = expr();
  if (i < toks.length) throw new Error(`Unexpected "${toks[i]}"`);
  return tree;
}

const clean = (d: Dim): Dim => Object.fromEntries(Object.entries(d).filter(([, v]) => Math.abs(v) > 1e-9));
const isNone = (d: Dim, ignoreAngle = false) => Object.keys(clean(d)).every((k) => ignoreAngle && k === 'angle');
export const sameDim = (a: Dim, b: Dim) => {
  const x = clean(a), y = clean(b);
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => Math.abs((x[k] ?? 0) - (y[k] ?? 0)) < 1e-9);
};
const combine = (a: Dim, b: Dim, s: number): Dim => {
  const out: Dim = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + s * v;
  return clean(out);
};
const scale = (a: Dim, s: number): Dim => clean(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v * s])));

function constValue(n: Node): number | undefined {
  if (n.t === 'num') return n.v;
  if (n.t === 'neg') {
    const v = constValue(n.a);
    return v === undefined ? undefined : -v;
  }
  if (n.t === 'bin') {
    const a = constValue(n.a), b = constValue(n.b);
    if (a === undefined || b === undefined) return undefined;
    return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : n.op === '/' ? a / b : a ** b;
  }
  return undefined;
}

export function formatDim(d: Dim): string {
  const e = Object.entries(clean(d));
  return e.length ? e.map(([k, v]) => (v === 1 ? k : `${k}^${+v.toFixed(3)}`)).join('·') : 'no dimension';
}

/** Dimension of the expression given each symbol's dimension; throws a teacher-readable error. */
export function dimensionOfExpression(src: string, symbols: Record<string, Dim>): Dim {
  const walk = (n: Node): Dim => {
    switch (n.t) {
      case 'num':
        return {};
      case 'sym': {
        if (n.name === 'pi') return {};
        const d = symbols[n.name];
        if (!d) throw new Error(`"${n.name}" is not a declared symbol`);
        return clean(d);
      }
      case 'neg':
        return walk(n.a);
      case 'call': {
        const a = walk(n.a);
        if (n.fn === 'sqrt') return scale(a, 0.5);
        if (n.fn === 'abs') return a;
        if (!isNone(a, n.fn === 'sin' || n.fn === 'cos')) throw new Error(`${n.fn}() needs a quantity without units, got ${formatDim(a)}`);
        return {};
      }
      case 'bin': {
        const a = walk(n.a), b = walk(n.b);
        if (n.op === '+' || n.op === '-') {
          if (!sameDim(a, b)) throw new Error(`Cannot ${n.op === '+' ? 'add' : 'subtract'} ${formatDim(a)} and ${formatDim(b)}`);
          return a;
        }
        if (n.op === '*') return combine(a, b, 1);
        if (n.op === '/') return combine(a, b, -1);
        if (!isNone(b)) throw new Error('An exponent must be a plain number');
        if (isNone(a)) return {};
        const p = constValue(n.b);
        if (p === undefined) throw new Error('A quantity with units can only be raised to a fixed number');
        return scale(a, p);
      }
    }
  };
  return walk(parseExpression(src));
}
