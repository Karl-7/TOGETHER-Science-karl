/**
 * A small, safe math expression language for lab specs. Expressions are parsed by hand into a tree of
 * closures: there is no eval, no Function constructor and no property access, so an expression can only read
 * the numbers it is given and call the math functions listed here.
 *
 * Grammar, loosest to tightest binding:
 *   cond ? a : b                ternary (right-associative)
 *   a || b, a && b              logical (1 or 0)
 *   == != < <= > >=             comparison (1 or 0)
 *   + -                         sum
 *   * / %                       product, remainder
 *   -a  +a  !a                  unary
 *   a ^ b                       power (right-associative; -2^2 is -4)
 *   number, name, f(args), ( )  primary
 * Numbers: 12, 0.5, .5, 1e-3. Constants: pi, tau.
 * Every result is a finite number: NaN and infinities become 0.
 */

export type Scope = Readonly<Record<string, number>>;
export type CompiledExpr = (scope: Scope) => number;

export class ExprError extends Error {
  constructor(
    message: string,
    readonly pos: number,
  ) {
    super(message);
    this.name = 'ExprError';
  }
}

export const MAX_EXPR_CHARS = 300;
const MAX_DEPTH = 40;

const clampFn = (x: number, lo: number, hi: number) => Math.min(Math.max(x, Math.min(lo, hi)), Math.max(lo, hi));

/** Math functions available to expressions, with their argument counts ([min, max]). */
export const EXPR_FUNCTIONS: Readonly<Record<string, { arity: [number, number]; fn: (...a: number[]) => number }>> = {
  sin: { arity: [1, 1], fn: Math.sin },
  cos: { arity: [1, 1], fn: Math.cos },
  tan: { arity: [1, 1], fn: Math.tan },
  asin: { arity: [1, 1], fn: Math.asin },
  acos: { arity: [1, 1], fn: Math.acos },
  atan: { arity: [1, 1], fn: Math.atan },
  atan2: { arity: [2, 2], fn: Math.atan2 },
  abs: { arity: [1, 1], fn: Math.abs },
  sqrt: { arity: [1, 1], fn: Math.sqrt },
  exp: { arity: [1, 1], fn: Math.exp },
  log: { arity: [1, 1], fn: Math.log },
  log10: { arity: [1, 1], fn: Math.log10 },
  pow: { arity: [2, 2], fn: Math.pow },
  floor: { arity: [1, 1], fn: Math.floor },
  ceil: { arity: [1, 1], fn: Math.ceil },
  round: { arity: [1, 1], fn: Math.round },
  sign: { arity: [1, 1], fn: Math.sign },
  hypot: { arity: [2, 3], fn: Math.hypot },
  min: { arity: [1, 8], fn: Math.min },
  max: { arity: [1, 8], fn: Math.max },
  clamp: { arity: [3, 3], fn: clampFn },
  lerp: { arity: [3, 3], fn: (a, b, k) => a + (b - a) * k },
  smoothstep: {
    arity: [3, 3],
    fn: (e0, e1, x) => {
      if (e0 === e1) return x < e0 ? 0 : 1;
      const k = clampFn((x - e0) / (e1 - e0), 0, 1);
      return k * k * (3 - 2 * k);
    },
  },
};

export const EXPR_CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, tau: Math.PI * 2 };

/** Names a spec may not use as identifiers: functions and constants. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([...Object.keys(EXPR_FUNCTIONS), ...Object.keys(EXPR_CONSTANTS)]);

type Tok =
  | { k: 'num'; v: number; p: number }
  | { k: 'id'; v: string; p: number }
  | { k: 'op'; v: string; p: number }
  | { k: 'end'; p: number };

const OPS2 = ['<=', '>=', '==', '!=', '&&', '||'];
const OPS1 = '+-*/%^()?:,<>!';

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    const start = i;
    if ((c >= '0' && c <= '9') || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      i += m[0].length;
      if (/[A-Za-z_.]/.test(src[i] ?? '')) throw new ExprError(`Malformed number at ${start + 1}.`, start);
      out.push({ k: 'num', v: Number(m[0]), p: start });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      i += m[0].length;
      out.push({ k: 'id', v: m[0], p: start });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (OPS2.includes(two)) {
      out.push({ k: 'op', v: two, p: start });
      i += 2;
      continue;
    }
    if (OPS1.includes(c)) {
      out.push({ k: 'op', v: c, p: start });
      i++;
      continue;
    }
    throw new ExprError(`Unexpected character "${c}" at ${start + 1}.`, start);
  }
  out.push({ k: 'end', p: src.length });
  return out;
}

const fin = (x: number) => (Number.isFinite(x) ? x : 0);
const truth = (x: number) => x !== 0 && !Number.isNaN(x);
const hasOwn = Object.prototype.hasOwnProperty;

function binary(op: string, a: CompiledExpr, b: CompiledExpr): CompiledExpr {
  switch (op) {
    case '+': return (s) => a(s) + b(s);
    case '-': return (s) => a(s) - b(s);
    case '*': return (s) => a(s) * b(s);
    case '/': return (s) => a(s) / b(s);
    case '%': return (s) => a(s) % b(s);
    case '^': return (s) => Math.pow(a(s), b(s));
    case '<': return (s) => (a(s) < b(s) ? 1 : 0);
    case '<=': return (s) => (a(s) <= b(s) ? 1 : 0);
    case '>': return (s) => (a(s) > b(s) ? 1 : 0);
    case '>=': return (s) => (a(s) >= b(s) ? 1 : 0);
    case '==': return (s) => (a(s) === b(s) ? 1 : 0);
    case '!=': return (s) => (a(s) !== b(s) ? 1 : 0);
    case '&&': return (s) => (truth(a(s)) && truth(b(s)) ? 1 : 0);
    case '||': return (s) => (truth(a(s)) || truth(b(s)) ? 1 : 0);
    default: throw new ExprError(`Unknown operator ${op}.`, 0);
  }
}

class Parser {
  private i = 0;
  private depth = 0;
  readonly used = new Set<string>();

  constructor(
    private readonly toks: Tok[],
    private readonly allowed: ReadonlySet<string>,
  ) {}

  private peek(): Tok {
    return this.toks[this.i]!;
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.k === 'op' && t.v === v;
  }
  private expect(v: string): void {
    const t = this.peek();
    if (t.k !== 'op' || t.v !== v) throw new ExprError(`Expected "${v}" at ${t.p + 1}.`, t.p);
    this.i++;
  }
  private enter(): void {
    if (++this.depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply.', this.peek().p);
  }

  parseAll(): CompiledExpr {
    const e = this.ternary();
    const t = this.peek();
    if (t.k !== 'end') throw new ExprError(`Unexpected "${t.k === 'num' ? t.v : (t as { v: string }).v}" at ${t.p + 1}.`, t.p);
    return e;
  }

  private ternary(): CompiledExpr {
    this.enter();
    const cond = this.logic(0);
    let out = cond;
    if (this.isOp('?')) {
      this.i++;
      const a = this.ternary();
      this.expect(':');
      const b = this.ternary();
      out = (s) => (truth(cond(s)) ? a(s) : b(s));
    }
    this.depth--;
    return out;
  }

  private static readonly LEVELS: string[][] = [['||'], ['&&'], ['==', '!=', '<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']];

  private logic(level: number): CompiledExpr {
    if (level >= Parser.LEVELS.length) return this.unary();
    const ops = Parser.LEVELS[level]!;
    let left = this.logic(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.k !== 'op' || !ops.includes(t.v)) return left;
      this.i++;
      left = binary(t.v, left, this.logic(level + 1));
    }
  }

  private unary(): CompiledExpr {
    const t = this.peek();
    if (t.k === 'op' && (t.v === '-' || t.v === '+' || t.v === '!')) {
      this.i++;
      this.enter();
      const a = this.unary();
      this.depth--;
      if (t.v === '-') return (s) => -a(s);
      if (t.v === '!') return (s) => (truth(a(s)) ? 0 : 1);
      return a;
    }
    return this.power();
  }

  private power(): CompiledExpr {
    const base = this.primary();
    if (this.isOp('^')) {
      this.i++;
      this.enter();
      const exp = this.unary();
      this.depth--;
      return binary('^', base, exp);
    }
    return base;
  }

  private primary(): CompiledExpr {
    const t = this.peek();
    if (t.k === 'num') {
      this.i++;
      const v = t.v;
      return () => v;
    }
    if (t.k === 'op' && t.v === '(') {
      this.i++;
      const e = this.ternary();
      this.expect(')');
      return e;
    }
    if (t.k === 'id') {
      this.i++;
      const name = t.v;
      if (this.isOp('(')) {
        const f = hasOwn.call(EXPR_FUNCTIONS, name) ? EXPR_FUNCTIONS[name] : undefined;
        if (!f) throw new ExprError(`Unknown function "${name}".`, t.p);
        this.i++;
        const args: CompiledExpr[] = [];
        if (!this.isOp(')')) {
          for (;;) {
            args.push(this.ternary());
            if (this.isOp(',')) {
              this.i++;
              continue;
            }
            break;
          }
        }
        this.expect(')');
        const [lo, hi] = f.arity;
        if (args.length < lo || args.length > hi) {
          throw new ExprError(`${name}() takes ${lo === hi ? lo : `${lo} to ${hi}`} argument${hi === 1 ? '' : 's'}, got ${args.length}.`, t.p);
        }
        const fn = f.fn;
        if (args.length === 1) {
          const a0 = args[0]!;
          return (s) => fn(a0(s));
        }
        if (args.length === 2) {
          const [a0, a1] = args as [CompiledExpr, CompiledExpr];
          return (s) => fn(a0(s), a1(s));
        }
        return (s) => fn(...args.map((a) => a(s)));
      }
      if (hasOwn.call(EXPR_CONSTANTS, name)) {
        const v = EXPR_CONSTANTS[name]!;
        return () => v;
      }
      if (hasOwn.call(EXPR_FUNCTIONS, name)) throw new ExprError(`"${name}" is a function: write ${name}(...).`, t.p);
      if (!this.allowed.has(name)) throw new ExprError(`Unknown name "${name}".`, t.p);
      this.used.add(name);
      return (s) => {
        const v = hasOwn.call(s, name) ? s[name] : 0;
        return typeof v === 'number' ? v : 0;
      };
    }
    if (t.k === 'end') throw new ExprError('Expression ends too early.', t.p);
    throw new ExprError(`Unexpected "${t.v}" at ${t.p + 1}.`, t.p);
  }
}

/**
 * Compile `src` into a function of a scope. Names other than `allowedNames`, the constants and the functions
 * are rejected. Throws ExprError when the expression is invalid. The result never throws and always returns a
 * finite number (missing names read as 0).
 */
export function compileExpr(src: string, allowedNames: Iterable<string>): CompiledExpr {
  return compileExprInfo(src, allowedNames).fn;
}

/** Like compileExpr, and also reports which of the allowed names the expression reads. */
export function compileExprInfo(src: string, allowedNames: Iterable<string>): { fn: CompiledExpr; names: string[] } {
  if (typeof src !== 'string') throw new ExprError('Expression must be a string.', 0);
  if (src.length > MAX_EXPR_CHARS) throw new ExprError(`Expression is longer than ${MAX_EXPR_CHARS} characters.`, MAX_EXPR_CHARS);
  if (src.trim() === '') throw new ExprError('Expression is empty.', 0);
  const allowed = allowedNames instanceof Set ? (allowedNames as ReadonlySet<string>) : new Set(allowedNames);
  const parser = new Parser(tokenize(src), allowed);
  const raw = parser.parseAll();
  return { fn: (s) => fin(raw(s)), names: [...parser.used] };
}

/** The error message for an invalid expression, or null when it is valid. */
export function exprError(src: string, allowedNames: Iterable<string>): string | null {
  try {
    compileExpr(src, allowedNames);
    return null;
  } catch (e) {
    return e instanceof ExprError ? e.message : 'Invalid expression.';
  }
}
