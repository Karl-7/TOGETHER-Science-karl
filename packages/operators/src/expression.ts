/**
 * Safe expression interpreter for model expressions such as "2*pi*sqrt(L/g)".
 *
 * Grammar (no eval, no Function, no property access):
 *   expr    := term (('+' | '-') term)*
 *   term    := unary (('*' | '/') unary)*
 *   unary   := ('-' | '+') unary | power
 *   power   := atom ('^' unary)?          right-associative, so 2^3^2 = 2^9
 *   atom    := number | name | name '(' expr ')' | '(' expr ')'
 * Constants: pi, e. Functions: sqrt, sin, cos, tan, exp, log (natural), ln, log10, abs.
 *
 * Every name lookup is an own-property check against an explicit allowlist. Inherited object members
 * (toString, constructor, valueOf, hasOwnProperty, ...) are never functions or constants; a symbol
 * resolves only from an own property of the value map. __proto__ is refused as a symbol because
 * assigning it changes an object's prototype instead of storing a value.
 */

export type Ast =
  | { type: 'num'; value: number }
  | { type: 'sym'; name: string }
  | { type: 'neg'; arg: Ast }
  | { type: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: Ast; right: Ast }
  | { type: 'call'; fn: string; arg: Ast };

/** A frozen lookup table with no prototype, so only the listed names exist in it. */
function table<T>(entries: Record<string, T>): Readonly<Record<string, T>> {
  const out = Object.create(null) as Record<string, T>;
  for (const [k, v] of Object.entries(entries)) out[k] = v;
  return Object.freeze(out);
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

export const FUNCTIONS: Readonly<Record<string, (x: number) => number>> = table({
  sqrt: Math.sqrt,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  log10: Math.log10,
  abs: Math.abs,
});

export const CONSTANTS: Readonly<Record<string, number>> = table({ pi: Math.PI, e: Math.E });

/** Names that may never be used as symbols, because assigning them rewires an object's prototype. */
export const RESERVED_NAMES: readonly string[] = Object.freeze(['__proto__']);

/** True only for the built-in function names (own-property lookup, never inherited members). */
export function isFunctionName(name: string): boolean {
  return hasOwn(FUNCTIONS, name);
}

/** True only for the built-in constant names pi and e. */
export function isConstantName(name: string): boolean {
  return hasOwn(CONSTANTS, name);
}

export class ExpressionError extends Error {}

type Tok = { k: 'num'; v: number } | { k: 'name'; v: string } | { k: 'op'; v: string };

const MAX_LENGTH = 2000;

function tokenize(src: string): Tok[] {
  if (src.length > MAX_LENGTH) throw new ExpressionError('Expression is too long.');
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ k: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (name) { out.push({ k: 'name', v: name[0] }); i += name[0].length; continue; }
    if ('+-*/^()'.includes(c)) { out.push({ k: 'op', v: c }); i++; continue; }
    throw new ExpressionError(`Unexpected character "${c}" at position ${i}.`);
  }
  return out;
}

export function parseExpression(src: string): Ast {
  const toks = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => { const t = toks[p]; return !!t && t.k === 'op' && t.v === v; };
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Expected "${v}".`);
    p++;
  };

  function expr(): Ast {
    if (++depth > 100) throw new ExpressionError('Expression is nested too deeply.');
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = (toks[p++] as { v: '+' | '-' }).v;
      left = { type: 'bin', op, left, right: term() };
    }
    depth--;
    return left;
  }
  function term(): Ast {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const op = (toks[p++] as { v: '*' | '/' }).v;
      left = { type: 'bin', op, left, right: unary() };
    }
    return left;
  }
  function unary(): Ast {
    if (isOp('-')) { p++; return { type: 'neg', arg: unary() }; }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power(): Ast {
    const base = atom();
    if (isOp('^')) { p++; return { type: 'bin', op: '^', left: base, right: unary() }; }
    return base;
  }
  function atom(): Ast {
    const t = peek();
    if (!t) throw new ExpressionError('Unexpected end of expression.');
    if (t.k === 'num') { p++; return { type: 'num', value: t.v }; }
    if (t.k === 'name') {
      p++;
      if (isOp('(')) {
        if (!isFunctionName(t.v)) throw new ExpressionError(`Unknown function "${t.v}".`);
        p++;
        const arg = expr();
        expect(')');
        return { type: 'call', fn: t.v, arg };
      }
      if (RESERVED_NAMES.includes(t.v)) throw new ExpressionError(`"${t.v}" is a reserved name and cannot be a symbol.`);
      return { type: 'sym', name: t.v };
    }
    if (t.v === '(') { p++; const e = expr(); expect(')'); return e; }
    throw new ExpressionError(`Unexpected "${t.v}".`);
  }

  if (toks.length === 0) throw new ExpressionError('Empty expression.');
  const ast = expr();
  if (p < toks.length) throw new ExpressionError(`Unexpected "${(toks[p] as Tok).v}" after end of expression.`);
  return ast;
}

/** Free symbols of an expression (excluding constants and function names). */
export function expressionSymbols(ast: Ast): string[] {
  const out = new Set<string>();
  const walk = (a: Ast): void => {
    if (a.type === 'sym') { if (!isConstantName(a.name)) out.add(a.name); }
    else if (a.type === 'neg' || a.type === 'call') walk(a.arg);
    else if (a.type === 'bin') { walk(a.left); walk(a.right); }
  };
  walk(ast);
  return [...out];
}

export function evaluateAst(ast: Ast, symbols: Record<string, number>): number {
  switch (ast.type) {
    case 'num': return ast.value;
    case 'sym': {
      if (RESERVED_NAMES.includes(ast.name)) throw new ExpressionError(`"${ast.name}" is a reserved name and cannot be a symbol.`);
      if (hasOwn(symbols, ast.name)) {
        const v = symbols[ast.name];
        if (typeof v !== 'number') throw new ExpressionError(`The value for symbol "${ast.name}" is not a number.`);
        return v;
      }
      if (isConstantName(ast.name)) return CONSTANTS[ast.name]!;
      throw new ExpressionError(`No value for symbol "${ast.name}".`);
    }
    case 'neg': return -evaluateAst(ast.arg, symbols);
    case 'call': {
      if (!isFunctionName(ast.fn)) throw new ExpressionError(`Unknown function "${ast.fn}".`);
      return FUNCTIONS[ast.fn]!(evaluateAst(ast.arg, symbols));
    }
    case 'bin': {
      const l = evaluateAst(ast.left, symbols);
      const r = evaluateAst(ast.right, symbols);
      switch (ast.op) {
        case '+': return l + r;
        case '-': return l - r;
        case '*': return l * r;
        case '/': return l / r;
        case '^': return l ** r;
      }
    }
  }
  throw new ExpressionError('Unknown expression node.');
}

/** Parse and evaluate in one step. Throws ExpressionError on bad syntax or missing symbols. */
export function evaluate(src: string, symbols: Record<string, number>): number {
  return evaluateAst(parseExpression(src), symbols);
}
