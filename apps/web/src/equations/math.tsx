// A small typesetter for the safe expression tree: fractions, roots, powers, π and named functions.
// It builds React elements only (no HTML strings), and a spoken form for screen readers.
import type { ReactNode } from 'react';
import type { ExprNode } from '@together/compiler';

/** Built-in constants, shown as π and e unless the model declares a symbol of that name. */
const CONSTANT_GLYPH: Record<string, string> = { pi: 'π', e: 'e' };
const isConst = (n: ExprNode, declared: ReadonlySet<string>) => n.type === 'sym' && n.name in CONSTANT_GLYPH && !declared.has(n.name);

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

/** "theta" -> θ, "x_0" -> x with subscript 0, "t10" -> t with subscript 10. */
export function symbolParts(name: string): { base: string; sub?: string } {
  const us = name.indexOf('_');
  let base = us > 0 ? name.slice(0, us) : name;
  let sub = us > 0 ? name.slice(us + 1).replace(/_/g, ' ') : undefined;
  const digits = !sub && /^([A-Za-z]+)(\d+)$/.exec(base);
  if (digits) { base = digits[1]!; sub = digits[2]; }
  return { base: GREEK[base] ?? base, sub: sub && (GREEK[sub] ?? sub) };
}

/** Plain-text glyph for a symbol, e.g. "θ" or "x₀"-style "x_0" fallback "x0". */
export function symbolText(name: string): string {
  const p = symbolParts(name);
  return p.sub ? `${p.base}${p.sub}` : p.base;
}

export function SymbolGlyph({ name }: { name: string }) {
  const p = symbolParts(name);
  const upright = p.base.length > 1 && !/^[Ͱ-Ͽ]$/.test(p.base);
  return (
    <span className={upright ? 'eq-id eq-id--word' : 'eq-id'}>
      {p.base}
      {p.sub && <sub className="eq-sub">{p.sub}</sub>}
    </span>
  );
}

const PREC: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3, '^': 4 };
function prec(n: ExprNode): number {
  if (n.type === 'bin') return PREC[n.op]!;
  if (n.type === 'neg') return PREC.neg!;
  return 5;
}
const isFrac = (n: ExprNode) => n.type === 'bin' && n.op === '/';
const hasFrac = (n: ExprNode): boolean =>
  isFrac(n) || (n.type === 'bin' && n.op !== '^' && (hasFrac(n.left) || hasFrac(n.right))) || ((n.type === 'neg' || n.type === 'call') && hasFrac(n.arg));
function startsWithNumber(n: ExprNode): boolean {
  if (n.type === 'num') return true;
  if (n.type === 'bin' && n.op !== '/') return prec(n.left) >= PREC[n.op]! && startsWithNumber(n.left);
  return false;
}
function fmtNum(v: number): string {
  return String(v).replace('-', '−');
}

export interface RenderOptions {
  /** Render a symbol (e.g. as an interactive chip). Defaults to the plain glyph. */
  symbol?: (name: string) => ReactNode;
  /** Symbols the model declares; a declared "pi" or "e" is a symbol, not the constant. */
  declared?: Iterable<string>;
}

/** Typeset an expression tree as nested spans. */
export function renderMath(node: ExprNode, opts: RenderOptions = {}): ReactNode {
  let key = 0;
  const k = () => key++;
  const sym = opts.symbol ?? ((name: string) => <SymbolGlyph name={name} />);
  const declared = new Set(opts.declared ?? []);
  const atom = (n: ExprNode) => n.type === 'sym' || n.type === 'num';

  const paren = (n: ExprNode): ReactNode => (
    <span key={k()} className={hasFrac(n) ? 'eq-paren eq-paren--tall' : 'eq-paren'}>
      <span className="eq-pl" aria-hidden="true">(</span>
      {r(n)}
      <span className="eq-pr" aria-hidden="true">)</span>
    </span>
  );
  const wrapIf = (n: ExprNode, cond: boolean) => (cond ? paren(n) : r(n));
  const op = (s: string) => <span key={k()} className="eq-op">{s}</span>;

  function r(n: ExprNode): ReactNode {
    switch (n.type) {
      case 'num': return <span key={k()} className="eq-num">{fmtNum(n.value)}</span>;
      case 'sym':
        if (isConst(n, declared)) return <span key={k()} className="eq-const">{CONSTANT_GLYPH[n.name]}</span>;
        return <span key={k()} className="eq-symwrap">{sym(n.name)}</span>;
      case 'neg': return <span key={k()} className="eq-row">{op('−')}{wrapIf(n.arg, prec(n.arg) <= 1)}</span>;
      case 'call': {
        if (n.fn === 'sqrt') {
          return (
            <span key={k()} className={hasFrac(n.arg) ? 'eq-sqrt eq-sqrt--tall' : 'eq-sqrt'}>
              <svg className="eq-sqrt__sign" viewBox="0 0 10 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                <path d="M0.5 14 L2.6 12.6 L5.2 23 L9.6 0.8 L10 0.8" vectorEffect="non-scaling-stroke" />
              </svg>
              <span className="eq-sqrt__body">{r(n.arg)}</span>
            </span>
          );
        }
        if (n.fn === 'abs') {
          return <span key={k()} className="eq-row"><span className="eq-bar">|</span>{r(n.arg)}<span className="eq-bar">|</span></span>;
        }
        if (n.fn === 'exp') {
          return <span key={k()} className="eq-row"><span className="eq-fn">e</span><sup className="eq-sup">{r(n.arg)}</sup></span>;
        }
        const name = n.fn === 'log' ? 'ln' : n.fn === 'log10' ? <>log<sub className="eq-sub">10</sub></> : n.fn;
        return <span key={k()} className="eq-row"><span className="eq-fn">{name}</span>{atom(n.arg) ? <span className="eq-thin">{r(n.arg)}</span> : paren(n.arg)}</span>;
      }
      case 'bin': {
        const { left, right } = n;
        if (n.op === '/') {
          return (
            <span key={k()} className="eq-frac">
              <span className="eq-frac__num">{r(left)}</span>
              <span className="eq-frac__den">{r(right)}</span>
            </span>
          );
        }
        if (n.op === '^') {
          const baseWrap = prec(left) < 5 || left.type === 'call';
          const exp = isFrac(right)
            ? <span className="eq-row">{r(right.type === 'bin' ? right.left : right)}<span className="eq-op eq-op--tight">/</span>{r(right.type === 'bin' ? right.right : right)}</span>
            : r(right);
          return <span key={k()} className="eq-row">{wrapIf(left, baseWrap)}<sup className="eq-sup">{exp}</sup></span>;
        }
        if (n.op === '*') {
          const l = wrapIf(left, prec(left) < 2);
          const rr = wrapIf(right, prec(right) < 2 || right.type === 'neg');
          const dot = startsWithNumber(right) && !(prec(right) < 2);
          return <span key={k()} className="eq-row">{l}{dot ? op('·') : <span className="eq-juxt" />}{rr}</span>;
        }
        // + and -
        const rr = wrapIf(right, right.type === 'neg' || (n.op === '-' && prec(right) <= 1));
        return <span key={k()} className="eq-row">{r(left)}{op(n.op === '-' ? '−' : '+')}{rr}</span>;
      }
    }
  }
  return r(node);
}

// ---------------------------------------------------------------------------------------------
// Spoken form
// ---------------------------------------------------------------------------------------------

type SpeakLang = 'en' | 'sv';

const SPOKEN: Record<SpeakLang, {
  fn: Record<string, string>; times: string; over: string; squared: string; cubed: string; power: string;
  plus: string; minus: string; neg: string; open: string; close: string; frac: (a: string, b: string) => string;
}> = {
  en: {
    fn: {
      sqrt: 'the square root of', sin: 'sine of', cos: 'cosine of', tan: 'tangent of', exp: 'e to the power of',
      log: 'the natural log of', ln: 'the natural log of', log10: 'log base 10 of', abs: 'the absolute value of',
    },
    times: 'times', over: 'over', squared: 'squared', cubed: 'cubed', power: 'to the power', plus: 'plus', minus: 'minus', neg: 'minus',
    open: 'open bracket', close: 'close bracket', frac: (a, b) => `the fraction ${a}, over ${b}, end fraction`,
  },
  sv: {
    fn: {
      sqrt: 'roten ur', sin: 'sinus av', cos: 'cosinus av', tan: 'tangens av', exp: 'e upphöjt till',
      log: 'naturliga logaritmen av', ln: 'naturliga logaritmen av', log10: 'tiologaritmen av', abs: 'absolutbeloppet av',
    },
    times: 'gånger', over: 'genom', squared: 'i kvadrat', cubed: 'i kubik', power: 'upphöjt till', plus: 'plus', minus: 'minus', neg: 'minus',
    open: 'parentes', close: 'slut parentes', frac: (a, b) => `bråket ${a}, genom ${b}, slut på bråket`,
  },
};

/** "2*pi*sqrt(L/g)" -> "2 pi times the square root of L over g" (or the Swedish reading). */
export function speak(node: ExprNode, symbolName: (name: string) => string = (s) => s, declared: Iterable<string> = [], lang: SpeakLang = 'en'): string {
  const dec = new Set(declared);
  const W = SPOKEN[lang];
  const num = (v: number) => (lang === 'sv' ? String(v).replace('.', ',') : String(v));
  const s = (n: ExprNode): string => {
    switch (n.type) {
      case 'num': return num(n.value);
      case 'sym': return isConst(n, dec) ? n.name : symbolName(n.name);
      case 'neg': return `${W.neg} ${grouped(n.arg, 1)}`;
      case 'call': return `${W.fn[n.fn]} ${s(n.arg)}`;
      case 'bin': {
        const { left, right } = n;
        if (n.op === '^') {
          if (right.type === 'num' && right.value === 2) return `${grouped(left, 4)} ${W.squared}`;
          if (right.type === 'num' && right.value === 3) return `${grouped(left, 4)} ${W.cubed}`;
          return `${grouped(left, 4)} ${W.power} ${grouped(right, 4)}`;
        }
        if (n.op === '/') {
          return prec(left) <= 1 || prec(right) <= 2 ? W.frac(s(left), s(right)) : `${s(left)} ${W.over} ${s(right)}`;
        }
        if (n.op === '*') {
          const juxt = left.type === 'num' && right.type === 'sym';
          return `${grouped(left, 2)}${juxt ? ' ' : ` ${W.times} `}${grouped(right, 2)}`;
        }
        return `${s(left)} ${n.op === '+' ? W.plus : W.minus} ${grouped(right, 2)}`;
      }
    }
  };
  const grouped = (n: ExprNode, min: number) => (prec(n) < min ? `${W.open} ${s(n)} ${W.close}` : s(n));
  return s(node);
}

/** Spoken name for a symbol: "theta" stays "theta"; "x_0" -> "x 0". */
export function spokenSymbol(name: string): string {
  return name.replace(/_/g, ' ');
}
