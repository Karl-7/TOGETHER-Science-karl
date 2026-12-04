import { compileHypothesis, type CompiledHypothesis, type DataPoint, type Hypothesis } from './hypothesis.js';

export interface ParamEstimate {
  value: number;
  /** Standard uncertainty; NaN when the data cannot determine it (e.g. one point without a stated uncertainty). */
  sigma: number;
}

export interface FitResult {
  hypothesisId: string;
  ok: boolean;
  error?: string;
  /** Free parameter estimates by name (empty for a hypothesis without free parameters). */
  params: Record<string, ParamEstimate>;
  n: number;
  /** Degrees of freedom, n minus the number of free parameters. */
  dof: number;
  /** Measured minus predicted, in data order. */
  residuals: number[];
  /** Residual divided by the point's uncertainty (only when every point has one). */
  normalized?: number[];
  /** True when every point carried an uncertainty, so chi2 is a weighted sum. */
  weighted: boolean;
  /** Sum of squared residuals. */
  sse: number;
  /** Sum of (residual / sy)^2. Only when weighted. */
  chi2?: number;
  reducedChi2?: number;
  /** Akaike information criterion (AICc when n is large enough for the small-sample correction). */
  aic: number;
  bic: number;
  /** Plain-language limits on what these numbers mean. */
  caveats: string[];
  /** Prediction at x with the fitted parameter. */
  predict: (x: number) => number;
  /** Standard uncertainty of the prediction at x that comes from the parameter uncertainty alone. */
  predictSigma: (x: number) => number;
}

const failed = (h: Hypothesis, n: number, error: string): FitResult => ({
  hypothesisId: h.id, ok: false, error, params: {}, n, dof: 0, residuals: [], weighted: false, sse: NaN,
  aic: Infinity, bic: Infinity, caveats: [], predict: () => NaN, predictSigma: () => NaN,
});

const finiteAll = (xs: number[]) => xs.every((v) => Number.isFinite(v));

/** Is f(x, k) = k * g(x) at every data point? Then the least-squares k has a closed form. */
function isProportional(c: CompiledHypothesis, xs: number[]): boolean {
  return xs.every((x) => {
    const g1 = c.f(x, 1);
    const g2 = c.f(x, 2);
    const g0 = c.f(x, 0);
    return Number.isFinite(g1) && Math.abs(g0) < 1e-12 * (1 + Math.abs(g1)) && Math.abs(g2 - 2 * g1) <= 1e-9 * (1 + Math.abs(g1));
  });
}

function weightedSse(c: CompiledHypothesis, data: DataPoint[], w: number[], k: number): number {
  let s = 0;
  for (let i = 0; i < data.length; i++) {
    const r = data[i]!.y - c.f(data[i]!.x, k);
    s += w[i]! * r * r;
  }
  return Number.isFinite(s) ? s : Infinity;
}

const dfdk = (c: CompiledHypothesis, x: number, k: number) => {
  const h = 1e-6 * Math.max(1, Math.abs(k));
  return (c.f(x, k + h) - c.f(x, k - h)) / (2 * h);
};

/** Levenberg-Marquardt on one parameter from several starting values; returns the best k found. */
function minimise1D(c: CompiledHypothesis, data: DataPoint[], w: number[]): number {
  const seeds = [1, -1, 0.1, 10, 0.01, 100, -10];
  let best = NaN;
  let bestS = Infinity;
  for (const seed of seeds) {
    let k = seed;
    let s = weightedSse(c, data, w, k);
    if (!Number.isFinite(s)) continue;
    let lambda = 1e-3;
    for (let it = 0; it < 200; it++) {
      let jtj = 0;
      let jtr = 0;
      for (let i = 0; i < data.length; i++) {
        const j = dfdk(c, data[i]!.x, k);
        const r = data[i]!.y - c.f(data[i]!.x, k);
        jtj += w[i]! * j * j;
        jtr += w[i]! * j * r;
      }
      if (!(jtj > 0)) break;
      let improved = false;
      for (let tries = 0; tries < 30; tries++) {
        const kNew = k + jtr / (jtj * (1 + lambda));
        const sNew = weightedSse(c, data, w, kNew);
        if (sNew < s) {
          const done = Math.abs(kNew - k) <= 1e-12 * (1 + Math.abs(k)) || s - sNew <= 1e-15 * (1 + s);
          k = kNew; s = sNew; lambda = Math.max(lambda / 10, 1e-12); improved = true;
          if (done) it = Infinity;
          break;
        }
        lambda *= 10;
      }
      if (!improved) break;
    }
    if (s < bestS) { bestS = s; best = k; }
  }
  return best;
}

/**
 * Least-squares fit of a one-parameter hypothesis. Weighted by 1/sy^2 when every point has sy > 0, otherwise
 * unweighted with the parameter uncertainty estimated from the residual scatter.
 */
export function fitHypothesis(h: Hypothesis, data: DataPoint[]): FitResult {
  let c: CompiledHypothesis;
  try {
    c = compileHypothesis(h);
  } catch (e) {
    return failed(h, data.length, e instanceof Error ? e.message : String(e));
  }
  const n = data.length;
  const p = c.param === null ? 0 : 1;
  if (n < p) return failed(h, n, 'No measurements yet, so the free parameter cannot be found.');
  const xs = data.map((d) => d.x);
  const weighted = n > 0 && data.every((d) => d.sy !== undefined && d.sy > 0 && Number.isFinite(d.sy));
  const w = data.map((d) => (weighted ? 1 / (d.sy! * d.sy!) : 1));

  let k = NaN;
  let curvature = NaN; // sum of w * (df/dk)^2 at the optimum
  if (p === 1) {
    if (isProportional(c, xs)) {
      let num = 0;
      let den = 0;
      data.forEach((d, i) => { const g = c.f(d.x, 1); num += w[i]! * g * d.y; den += w[i]! * g * g; });
      if (!(den > 0)) return failed(h, n, `"${h.expression}" predicts zero at every measured condition, so ${c.param} cannot be found.`);
      k = num / den;
      curvature = den;
    } else {
      k = minimise1D(c, data, w);
      if (!Number.isFinite(k)) return failed(h, n, `"${h.expression}" gives no real value at some measured conditions.`);
      curvature = data.reduce((s, d, i) => s + w[i]! * dfdk(c, d.x, k) ** 2, 0);
    }
  }

  const predict = (x: number) => c.f(x, k);
  const pred = xs.map(predict);
  if (!finiteAll(pred)) return failed(h, n, `"${h.expression}" gives no real value at some measured conditions.`);
  const residuals = data.map((d, i) => d.y - pred[i]!);
  const sse = residuals.reduce((s, r) => s + r * r, 0);
  const dof = n - p;
  const caveats: string[] = [];

  let sigmaK = NaN;
  if (p === 1 && curvature > 0) {
    if (weighted) sigmaK = 1 / Math.sqrt(curvature);
    else if (dof > 0) sigmaK = Math.sqrt(sse / dof / curvature);
  }
  const params: Record<string, ParamEstimate> = c.param === null ? {} : { [c.param]: { value: k, sigma: sigmaK } };
  const predictSigma = (x: number) => (p === 0 ? 0 : Math.abs(dfdk(c, x, k)) * sigmaK);

  let chi2: number | undefined;
  let aic: number;
  let bic: number;
  if (weighted) {
    chi2 = residuals.reduce((s, r, i) => s + w[i]! * r * r, 0);
    aic = chi2 + 2 * p;
    bic = chi2 + p * Math.log(Math.max(n, 1));
  } else {
    const msse = Math.max(sse / Math.max(n, 1), 1e-300);
    aic = n * Math.log(msse) + 2 * p;
    bic = n * Math.log(msse) + p * Math.log(Math.max(n, 1));
    caveats.push('The points have no stated uncertainty, so this fit cannot say whether the misses are bigger than chance scatter.');
  }
  if (n - p - 1 > 0) aic += (2 * p * (p + 1)) / (n - p - 1);
  if (n < 6) caveats.push(`With only ${n} point${n === 1 ? '' : 's'}, AIC and BIC are rough guides, not tests.`);
  if (p === 1 && !Number.isFinite(sigmaK)) caveats.push(`The uncertainty of ${c.param} cannot be estimated from ${n} point${n === 1 ? '' : 's'}.`);

  return {
    hypothesisId: h.id, ok: true, params, n, dof, residuals,
    normalized: weighted ? residuals.map((r, i) => r / data[i]!.sy!) : undefined,
    weighted, sse, chi2, reducedChi2: chi2 !== undefined && dof > 0 ? chi2 / dof : undefined,
    aic, bic, caveats, predict, predictSigma,
  };
}
