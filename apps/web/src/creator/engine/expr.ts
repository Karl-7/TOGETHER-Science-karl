// A small, safe math evaluator for lab expressions. No property access, no calls beyond the math functions
// listed below, no assignment: an expression can only compute a number from the names it is given.

export type Scope = Record<string, number>;
export type Compiled = (scope: Scope) => number;

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, log: Math.log, log10: Math.log10, pow: Math.pow,
  min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, hypot: Math.hypot,
  clamp: (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi),
  lerp: (a: number, b: number, k: number) => a + (b - a) * k,
};
const CONSTS: Record<string, number> = { pi: Math.PI, PI: Math.PI, e: Math.E, E: Math.E, tau: Math.PI * 2 };

type Tok = { k: 'n'; v: number } | { k: 'id'; v: string } | { k: 'op'; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === '\n') { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ k: 'n', v: parseFloat(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ k: 'id', v: id[0] }); i += id[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||', '**'].includes(two)) { out.push({ k: 'op', v: two === '**' ? '^' : two }); i += 2; continue; }
    if ('+-*/%^(),?:<>!'.includes(c)) { out.push({ k: 'op', v: c }); i++; continue; }
    throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

/** Compile an expression once; the returned function is cheap to call every frame. Unknown names read as 0. */
export function compileExpr(src: string): Compiled {
  const toks = lex(String(src ?? ''));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => { const t = toks[p]; return !!t && t.k === 'op' && t.v === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new Error(`Expected "${v}"`); p++; };

  const ternary = (): Compiled => {
    const c = or();
    if (isOp('?')) { p++; const a = ternary(); expect(':'); const b = ternary(); return (s) => (c(s) ? a(s) : b(s)); }
    return c;
  };
  const bin = (next: () => Compiled, ops: Record<string, (a: number, b: number) => number>) => (): Compiled => {
    let left = next();
    for (;;) {
      const t = peek();
      if (!t || t.k !== 'op' || !(t.v in ops)) return left;
      p++;
      const f = ops[t.v]!;
      const l = left;
      const r = next();
      left = (s) => f(l(s), r(s));
    }
  };
  const unary = (): Compiled => {
    if (isOp('-')) { p++; const u = unary(); return (s) => -u(s); }
    if (isOp('+')) { p++; return unary(); }
    if (isOp('!')) { p++; const u = unary(); return (s) => (u(s) ? 0 : 1); }
    return power();
  };
  const power = (): Compiled => {
    const base = atom();
    if (isOp('^')) { p++; const ex = unary(); return (s) => Math.pow(base(s), ex(s)); }
    return base;
  };
  const mul = bin(unary, { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b });
  const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const cmp = bin(add, { '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) });
  const and = bin(cmp, { '&&': (a, b) => +(!!a && !!b) });
  const or = bin(and, { '||': (a, b) => +(!!a || !!b) });
  function atom(): Compiled {
    const t = toks[p++];
    if (!t) throw new Error('Unexpected end');
    if (t.k === 'n') { const v = t.v; return () => v; }
    if (t.k === 'op' && t.v === '(') { const e = ternary(); expect(')'); return e; }
    if (t.k === 'id') {
      const name = t.v;
      if (isOp('(')) {
        p++;
        const f = FUNCS[name];
        if (!f) throw new Error(`Unknown function ${name}`);
        const args: Compiled[] = [];
        if (!isOp(')')) { do { args.push(ternary()); } while (isOp(',') && ++p); }
        expect(')');
        return (s) => f(...args.map((a) => a(s)));
      }
      if (name in CONSTS) { const v = CONSTS[name]!; return (s) => (name in s ? s[name]! : v); }
      return (s) => s[name] ?? 0;
    }
    throw new Error(`Unexpected "${t.v}"`);
  }
  const fn = ternary();
  if (p < toks.length) throw new Error('Unexpected input');
  return fn;
}
