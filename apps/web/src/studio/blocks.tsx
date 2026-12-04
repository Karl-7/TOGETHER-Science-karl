// The eight authoring blocks. Each edits its own slice of the draft directly; nothing here needs YAML.
import { useState } from 'react';
import type { AnalysisNode, ModelSpec, PlotSpec, QuantityKind, RequiredCapability, Variable } from '@together/protocol';
import { QuantityKind as QuantityKinds } from '@together/protocol';
import { units, type ChannelChoice, type OperatorInfo } from './compat';
import { dimensionOfExpression, formatDim, sameDim, type Dim } from './dimension';
import { CsvList, CsvNumbers, Field, Num, RemoveButton, Select, StringList, Text } from './fields';
import { UNIT_CHOICES, type BlockId, type Manifest } from './model';

export type Update = (fn: (d: Manifest) => void) => void;
export interface BlockCtx {
  channels: ChannelChoice[];
  channelsFrom: 'station' | 'registry';
  operators: OperatorInfo[];
  scenes: string[];
}
interface Props {
  m: Manifest;
  update: Update;
  ctx: BlockCtx;
}

const KINDS = QuantityKinds.options;

function uniqueId(base: string, taken: string[]): string {
  let i = 1;
  while (taken.includes(`${base}${i}`)) i++;
  return `${base}${i}`;
}
const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'x';

// -------------------------------------------------------------------------------------------------
// Variables (used by What changes / What we measure / What stays fixed)
// -------------------------------------------------------------------------------------------------

function requiredChannels(m: Manifest): string[] {
  return [...new Set(m.apparatus.requires.flatMap((r) => r.accepts))];
}

function VariableRow({ m, v, i, update }: { m: Manifest; v: Variable; i: number; update: Update }) {
  const set = (fn: (x: Variable) => void) => update((d) => fn(d.variables[i]!));
  const unitOptions = UNIT_CHOICES[v.quantity] ?? ['1'];
  const sourceKinds = ['channel', 'manual', 'derived', 'model', 'condition'] as const;
  const s = v.source;
  return (
    <div className="st-card">
      <div className="st-grid">
        <Field label="Name">
          <Text value={v.label} onChange={(x) => set((y) => void (y.label = x))} />
        </Field>
        <Field label="Short id">
          <Text value={v.id} onChange={(x) => set((y) => void (y.id = toId(x)))} />
        </Field>
        <Field label="Quantity">
          <Select<QuantityKind>
            value={v.quantity}
            options={KINDS}
            onChange={(k) => set((y) => {
              y.quantity = k;
              if (!(UNIT_CHOICES[k] ?? []).includes(y.unit)) y.unit = UNIT_CHOICES[k]?.[0] ?? '1';
            })}
          />
        </Field>
        <Field label="Unit">
          <Select value={v.unit} options={unitOptions} onChange={(u) => set((y) => void (y.unit = u))} />
        </Field>
        <Field label="Comes from">
          <Select
            value={s.kind}
            options={sourceKinds}
            labels={{ channel: 'Instrument channel', manual: 'Manual reading', derived: 'Analysis step', model: 'Model', condition: 'Set by the teacher' }}
            onChange={(k) => set((y) => {
              y.source =
                k === 'channel' ? { kind: 'channel', capability: requiredChannels(m)[0] ?? '' }
                : k === 'manual' ? { kind: 'manual', instrument: 'ruler' }
                : k === 'derived' ? { kind: 'derived', node: m.analysis[0]?.id ?? '' }
                : k === 'model' ? { kind: 'model', model: m.models[0]?.id ?? '' }
                : { kind: 'condition' };
            })}
          />
        </Field>
        {s.kind === 'channel' && (
          <Field label="Channel">
            <Select value={s.capability || undefined} options={requiredChannels(m)} onChange={(c) => set((y) => void (y.source = { kind: 'channel', capability: c }))} />
          </Field>
        )}
        {s.kind === 'manual' && (
          <>
            <Field label="Instrument">
              <Text value={s.instrument} onChange={(x) => set((y) => void (y.source = { ...s, instrument: x }))} />
            </Field>
            <Field label={`Resolution (${v.unit})`}>
              <Num value={s.resolution} onChange={(x) => set((y) => void (y.source = { ...s, resolution: x }))} />
            </Field>
          </>
        )}
        {s.kind === 'derived' && (
          <Field label="Step">
            <Select value={s.node || undefined} options={m.analysis.map((n) => n.id)} onChange={(x) => set((y) => void (y.source = { kind: 'derived', node: x }))} />
          </Field>
        )}
        {s.kind === 'model' && (
          <Field label="Model">
            <Select value={s.model || undefined} options={m.models.map((x) => x.id)} onChange={(x) => set((y) => void (y.source = { kind: 'model', model: x }))} />
          </Field>
        )}
        <Field label="Role">
          <Select<Variable['role']> value={v.role} options={['independent', 'dependent', 'observed', 'controlled']} onChange={(r) => set((y) => void (y.role = r))} />
        </Field>
      </div>
      <RemoveButton what={v.label || v.id} onClick={() => update((d) => void d.variables.splice(i, 1))} />
    </div>
  );
}

function Variables({ m, update, roles, make, addLabel }: { m: Manifest; update: Update; roles: Variable['role'][]; make: (m: Manifest) => Variable; addLabel: string }) {
  const rows = m.variables.map((v, i) => ({ v, i })).filter(({ v }) => roles.includes(v.role));
  return (
    <div className="st-list">
      {rows.map(({ v, i }) => (
        <VariableRow key={i} m={m} v={v} i={i} update={update} />
      ))}
      <button type="button" className="st-add" onClick={() => update((d) => void d.variables.push(make(d)))}>
        + {addLabel}
      </button>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// Blocks
// -------------------------------------------------------------------------------------------------

function QuestionBlock({ m, update }: Props) {
  const p = m.learner.prediction;
  return (
    <div className="st-grid">
      <Field label="Title" wide>
        <Text value={m.title} onChange={(x) => update((d) => void (d.title = x))} />
      </Field>
      <Field label="Question students investigate" wide>
        <Text area value={m.learning.question} placeholder="How does … affect …?" onChange={(x) => update((d) => void (d.learning.question = x))} />
      </Field>
      <Field label="Summary for teachers" wide>
        <Text value={m.summary} onChange={(x) => update((d) => void (d.summary = x))} />
      </Field>
      <Field label="Learning objective" wide>
        <Text value={m.learning.objective} onChange={(x) => update((d) => void (d.learning.objective = x))} />
      </Field>
      <Field label="Subject">
        <Select value={m.family} options={['mechanics', 'kinematics', 'optics-sensing', 'acoustics', 'thermal', 'environment', 'computing', 'engineering', 'other'] as const} onChange={(x) => update((d) => void (d.family = x))} />
      </Field>
      <Field label="Mode">
        <Select value={m.learning.mode} options={['guided', 'inquiry', 'mystery', 'demonstration'] as const} onChange={(x) => update((d) => void (d.learning.mode = x))} />
      </Field>
      <Field label="Experiment id">
        <Text value={m.id} onChange={(x) => update((d) => void (d.id = x.toLowerCase()))} />
      </Field>
      <Field label="Prediction prompt" wide>
        <Text
          value={p?.prompt}
          placeholder="What do you expect will happen?"
          onChange={(x) => update((d) => void (d.learner.prediction = x ? { kind: 'choice', ...d.learner.prediction, prompt: x } : undefined))}
        />
      </Field>
      {p && (
        <>
          <Field label="Answer type">
            <Select value={p.kind} options={['choice', 'value', 'sketch'] as const} onChange={(k) => update((d) => void (d.learner.prediction!.kind = k))} />
          </Field>
          {p.kind === 'choice' && (
            <Field label="Choices" wide>
              <StringList items={p.choices ?? []} addLabel="Choice" onChange={(c) => update((d) => void (d.learner.prediction!.choices = c))} />
            </Field>
          )}
          {p.kind === 'value' && (
            <Field label="Unit">
              <Text value={p.unit} onChange={(u) => update((d) => void (d.learner.prediction!.unit = u))} />
            </Field>
          )}
        </>
      )}
    </div>
  );
}

function ChangesBlock({ m, update }: Props) {
  return (
    <Variables
      m={m}
      update={update}
      roles={['independent']}
      addLabel="Variable students change"
      make={(d) => ({ id: uniqueId('changed', d.variables.map((v) => v.id)), label: '', quantity: 'length', unit: 'cm', role: 'independent', source: { kind: 'condition' } })}
    />
  );
}

function RequirementRow({ r, i, update, channels }: { r: RequiredCapability; i: number; update: Update; channels: ChannelChoice[] }) {
  const set = (fn: (x: RequiredCapability) => void) => update((d) => fn(d.apparatus.requires[i]!));
  const missing = r.accepts.filter((a) => !channels.some((c) => c.id === a));
  return (
    <div className="st-card">
      <div className="st-grid">
        <Field label="Why it is needed" wide>
          <Text value={r.why} onChange={(x) => set((y) => void (y.why = x))} />
        </Field>
        <Field label="Minimum rate (Hz)">
          <Num value={r.minRateHz} min={0} onChange={(x) => set((y) => void (y.minRateHz = x))} />
        </Field>
        <Field label="Requirement id">
          <Text value={r.id} onChange={(x) => set((y) => void (y.id = x))} />
        </Field>
      </div>
      <fieldset className="st-channels">
        <legend>Accepted channels</legend>
        {channels.map((c) => (
          <label key={c.id} className="st-check">
            <input
              type="checkbox"
              checked={r.accepts.includes(c.id)}
              onChange={(e) => set((y) => void (y.accepts = e.target.checked ? [...y.accepts, c.id] : y.accepts.filter((a) => a !== c.id)))}
            />
            <span>
              {c.label} <small>{c.kind}, {c.unit}{c.rateHz ? `, up to ${c.rateHz} Hz` : ''}{c.evidence === 'unknown' ? ', unverified' : ''}</small>
            </span>
          </label>
        ))}
        {missing.map((a) => (
          <label key={a} className="st-check st-missing">
            <input type="checkbox" checked onChange={() => set((y) => void (y.accepts = y.accepts.filter((x) => x !== a)))} />
            <span>
              {a} <small>not available here</small>
            </span>
          </label>
        ))}
      </fieldset>
      <RemoveButton what={r.why || r.id} onClick={() => update((d) => void d.apparatus.requires.splice(i, 1))} />
    </div>
  );
}

function MeasureBlock({ m, update, ctx }: Props) {
  return (
    <>
      <h4>Instrument channels</h4>
      {ctx.channels.length === 0 && <p className="st-note">No channels. Connect a station.</p>}
      <div className="st-list">
        {m.apparatus.requires.map((r, i) => (
          <RequirementRow key={i} r={r} i={i} update={update} channels={ctx.channels} />
        ))}
        {ctx.channels.length > 0 && (
          <button
            type="button"
            className="st-add"
            onClick={() => update((d) => void d.apparatus.requires.push({ id: uniqueId('channel', d.apparatus.requires.map((r) => r.id)), accepts: [ctx.channels[0]!.id], why: '' }))}
          >
            + Channel
          </button>
        )}
      </div>
      <h4>Measured variables</h4>
      <Variables
        m={m}
        update={update}
        roles={['dependent', 'observed']}
        addLabel="Measured variable"
        make={(d) => {
          const cap = requiredChannels(d)[0];
          const ch = ctx.channels.find((c) => c.id === cap);
          const kind = (ch && KINDS.includes(ch.kind as QuantityKind) ? ch.kind : 'length') as QuantityKind;
          return { id: uniqueId('measured', d.variables.map((v) => v.id)), label: ch?.label ?? '', quantity: kind, unit: ch?.unit ?? UNIT_CHOICES[kind][0]!, role: 'dependent', source: cap ? { kind: 'channel', capability: cap } : { kind: 'manual', instrument: 'ruler' } };
        }}
      />
    </>
  );
}

function FixedBlock({ m, update }: Props) {
  return (
    <>
      <Variables
        m={m}
        update={update}
        roles={['controlled']}
        addLabel="Controlled variable"
        make={(d) => ({ id: uniqueId('fixed', d.variables.map((v) => v.id)), label: '', quantity: 'length', unit: 'cm', role: 'controlled', source: { kind: 'manual', instrument: 'ruler' } })}
      />
      <h4>Apparatus</h4>
      <StringList items={m.apparatus.objects} addLabel="Object" placeholder="e.g. toy car, ramp, ruler" onChange={(x) => update((d) => void (d.apparatus.objects = x))} />
      <h4>Setup steps</h4>
      <StringList
        items={m.apparatus.setup.map((s) => s.text)}
        addLabel="Step"
        onChange={(texts) => update((d) => void (d.apparatus.setup = texts.map((text, i) => ({ ...(d.apparatus.setup[i] ?? {}), id: d.apparatus.setup[i]?.id ?? `step${i + 1}`, text }))))}
      />
      <h4>Safety</h4>
      <div className="st-grid">
        <Field label="Safety scope" wide>
          <Text area value={m.safety.scope} placeholder="What students may and may not do" onChange={(x) => update((d) => void (d.safety.scope = x))} />
        </Field>
        <Field label="Supervision">
          <Select value={m.safety.supervision} options={['none', 'teacher-present', 'teacher-led'] as const} onChange={(x) => update((d) => void (d.safety.supervision = x))} />
        </Field>
      </div>
      <StringList items={m.safety.stopConditions} addLabel="Stop condition" onChange={(x) => update((d) => void (d.safety.stopConditions = x))} />
    </>
  );
}

function CollectBlock({ m, update }: Props) {
  return (
    <div className="st-grid">
      <Field label="Recording time per trial (s)">
        <Num value={m.acquisition.durationS} min={0} onChange={(x) => update((d) => void (d.acquisition.durationS = x ?? 0))} />
      </Field>
      <Field label="Minimum sample rate (Hz)">
        <Num value={m.acquisition.minRateHz} min={0} onChange={(x) => update((d) => void (d.acquisition.minRateHz = x || undefined))} />
      </Field>
      <Field label="Missing samples">
        <Select value={m.acquisition.missingData} options={['flag', 'flag-and-exclude'] as const} labels={{ flag: 'Flag them', 'flag-and-exclude': 'Flag and exclude' }} onChange={(x) => update((d) => void (d.acquisition.missingData = x))} />
      </Field>
    </div>
  );
}

// ---- analysis -----------------------------------------------------------------------------------

function refOptions(m: Manifest, beforeNode: number): { value: string; label: string }[] {
  return [
    ...m.variables.map((v) => ({ value: `var:${v.id}`, label: `Variable: ${v.label || v.id}` })),
    ...m.analysis.slice(0, beforeNode).map((n) => ({ value: `node:${n.id}`, label: `Step: ${n.label || n.id}` })),
    ...m.models.map((x) => ({ value: `model:${x.id}`, label: `Model: ${x.label || x.id}` })),
  ];
}

interface ZodLike {
  _def?: { typeName?: string; innerType?: ZodLike; type?: ZodLike; values?: string[]; shape?: () => Record<string, ZodLike>; defaultValue?: () => unknown };
  shape?: Record<string, ZodLike>;
  description?: string;
}
function unwrap(z: ZodLike): { base: ZodLike; optional: boolean; def?: unknown } {
  let cur = z, optional = false, def: unknown;
  while (cur?._def?.innerType) {
    if (cur._def.typeName === 'ZodDefault') def = cur._def.defaultValue?.();
    if (cur._def.typeName === 'ZodOptional' || cur._def.typeName === 'ZodDefault') optional = true;
    cur = cur._def.innerType;
  }
  return { base: cur, optional, def };
}

function ParamsForm({ schema, value, onChange }: { schema: unknown; value: Record<string, unknown>; onChange: (v: Record<string, unknown>) => void }) {
  const z = schema as ZodLike | undefined;
  const shape = z?.shape ?? z?._def?.shape?.();
  if (!shape) return null;
  const entries = Object.entries(shape);
  if (!entries.length) return null;
  return (
    <div className="st-grid">
      {entries.map(([k, f]) => {
        const { base, def } = unwrap(f);
        const t = base?._def?.typeName;
        const cur = value[k];
        const set = (v: unknown) => {
          const next = { ...value };
          if (v === undefined || v === '') delete next[k];
          else next[k] = v;
          onChange(next);
        };
        const label = (f.description ?? base.description ?? k).toString();
        return (
          <Field key={k} label={label}>
            {t === 'ZodNumber' ? (
              <Num value={typeof cur === 'number' ? cur : undefined} onChange={set} />
            ) : t === 'ZodBoolean' ? (
              <input type="checkbox" checked={cur === undefined ? def === true : cur === true} onChange={(e) => set(e.target.checked)} />
            ) : t === 'ZodArray' ? (
              <CsvList<string | number> numeric={base._def?.type?._def?.typeName === 'ZodNumber'} value={Array.isArray(cur) ? (cur as (string | number)[]) : undefined} onChange={set} />
            ) : t === 'ZodEnum' ? (
              <Select value={(cur as string | undefined) ?? (def as string | undefined)} options={base._def?.values ?? []} onChange={set} />
            ) : (
              <Text value={cur === undefined ? '' : String(cur)} placeholder={def === undefined ? '' : String(def)} onChange={set} />
            )}
          </Field>
        );
      })}
    </div>
  );
}

function NodeRow({ m, n, i, update, ops }: { m: Manifest; n: AnalysisNode; i: number; update: Update; ops: OperatorInfo[] }) {
  const op = ops.find((o) => o.id === n.op);
  const inputs = op?.inputs ?? Object.keys(n.inputs);
  const refs = refOptions(m, i);
  const set = (fn: (x: AnalysisNode) => void) => update((d) => fn(d.analysis[i]!));
  return (
    <div className="st-card">
      <div className="st-grid">
        <Field label="Operation">
          {ops.length ? (
            <select value={n.op} onChange={(e) => set((y) => { y.op = e.target.value; y.params = {}; })}>
              {!op && <option value={n.op}>{n.op} (not a vetted operator)</option>}
              {ops.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          ) : (
            <input value={n.op} readOnly />
          )}
        </Field>
        <Field label="Label">
          <Text value={n.label} onChange={(x) => set((y) => void (y.label = x || undefined))} />
        </Field>
        <Field label="Step id">
          <Text value={n.id} onChange={(x) => set((y) => void (y.id = toId(x)))} />
        </Field>
        {inputs.map((name) => (
          <Field key={name} label={`Input: ${name}`}>
            <select value={n.inputs[name] ?? ''} onChange={(e) => set((y) => void (y.inputs = { ...y.inputs, [name]: e.target.value }))}>
              <option value="">Choose…</option>
              {n.inputs[name] && !refs.some((r) => r.value === n.inputs[name]) && <option value={n.inputs[name]}>{n.inputs[name]} (missing)</option>}
              {refs.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      {op?.description && <p className="st-note">{op.description}</p>}
      {op?.params ? <ParamsForm schema={op.params} value={n.params} onChange={(p) => set((y) => void (y.params = p))} /> : null}
      <RemoveButton what={n.label || n.id} onClick={() => update((d) => void d.analysis.splice(i, 1))} />
    </div>
  );
}

// ---- model --------------------------------------------------------------------------------------

const FALLBACK_DIMS: Record<string, Dim> = {
  mm: { L: 1 }, cm: { L: 1 }, m: { L: 1 }, s: { T: 1 }, ms: { T: 1 }, min: { T: 1 }, Hz: { T: -1 }, kHz: { T: -1 },
  'm/s': { L: 1, T: -1 }, 'cm/s': { L: 1, T: -1 }, 'mm/s': { L: 1, T: -1 }, 'km/h': { L: 1, T: -1 }, 'm/s^2': { L: 1, T: -2 },
  deg: { angle: 1 }, rad: { angle: 1 }, 'deg/s': { angle: 1, T: -1 }, 'rad/s': { angle: 1, T: -1 }, g: { M: 1 }, kg: { M: 1 },
  K: { Θ: 1 }, degC: { Θ: 1 }, degF: { Θ: 1 }, '1': {}, '%RH': {}, ppm: {}, dB: {},
};
function dimOfUnit(u: string): Dim | undefined {
  try {
    if (units.dimensionOf) return units.dimensionOf(u);
    if (units.parseUnit) return units.parseUnit(u).dim;
  } catch {
    return undefined;
  }
  return FALLBACK_DIMS[u];
}

export function modelDimensionCheck(x: ModelSpec): { ok: boolean; text: string } {
  const syms: Record<string, Dim> = {};
  for (const [k, s] of Object.entries(x.symbols)) {
    const d = dimOfUnit(s.unit);
    if (!d) return { ok: false, text: `Unknown unit "${s.unit}" for ${k}` };
    syms[k] = d;
  }
  const out = dimOfUnit(x.output.unit);
  if (!out) return { ok: false, text: `Unknown output unit "${x.output.unit}"` };
  try {
    const got = dimensionOfExpression(x.expression, syms);
    return sameDim(got, out)
      ? { ok: true, text: `Units agree: the result is ${formatDim(got)}, as ${x.output.unit} should be.` }
      : { ok: false, text: `The expression gives ${formatDim(got)}, but ${x.output.symbol} in ${x.output.unit} needs ${formatDim(out)}.` };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}

function AddSymbol({ taken, onAdd }: { taken: string[]; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !taken.includes(name) && name !== 'pi';
  return (
    <div className="st-row">
      <input className="st-mono st-short" value={name} placeholder="Symbol, e.g. L" aria-label="New symbol name" onChange={(e) => setName(e.target.value.trim())} />
      <button type="button" className="st-add" disabled={!valid} onClick={() => { onAdd(name); setName(''); }}>+ Symbol</button>
    </div>
  );
}

function ModelRow({ m, x, i, update }: { m: Manifest; x: ModelSpec; i: number; update: Update }) {
  const set = (fn: (y: ModelSpec) => void) => update((d) => fn(d.models[i]!));
  const check = x.expression.trim() ? modelDimensionCheck(x) : undefined;
  const symbolNames = Object.keys(x.symbols);
  return (
    <div className="st-card">
      <div className="st-grid">
        <Field label="Model name">
          <Text value={x.label} onChange={(v) => set((y) => void (y.label = v))} />
        </Field>
        <Field label="Model id">
          <Text value={x.id} onChange={(v) => set((y) => void (y.id = toId(v)))} />
        </Field>
        <Field label={`${x.output.symbol || 'result'} =`} wide>
          <input className="st-mono" value={x.expression} placeholder="e.g. 2*pi*sqrt(L/g)" onChange={(e) => set((y) => void (y.expression = e.target.value))} />
        </Field>
      </div>
      {check && <p className={check.ok ? 'st-ok' : 'st-bad'} role="status">{check.ok ? '✓ ' : '✗ '}{check.text}</p>}
      <div className="st-grid">
        <Field label="Result symbol">
          <Text value={x.output.symbol} onChange={(v) => set((y) => void (y.output.symbol = v))} />
        </Field>
        <Field label="Result quantity">
          <Select<QuantityKind> value={x.output.quantity} options={KINDS} onChange={(k) => set((y) => { y.output.quantity = k; y.output.unit = UNIT_CHOICES[k][0]!; })} />
        </Field>
        <Field label="Result unit">
          <Select value={x.output.unit} options={UNIT_CHOICES[x.output.quantity]} onChange={(u) => set((y) => void (y.output.unit = u))} />
        </Field>
      </div>
      <h5>Symbols</h5>
      {symbolNames.map((k) => {
        const s = x.symbols[k]!;
        return (
          <div className="st-row st-symbol" key={k}>
            <code>{k}</code>
            <Select<QuantityKind> value={s.quantity} options={KINDS} onChange={(q) => set((y) => void (y.symbols[k] = { ...s, quantity: q, unit: UNIT_CHOICES[q][0]! }))} />
            <Select value={s.unit} options={UNIT_CHOICES[s.quantity]} onChange={(u) => set((y) => void (y.symbols[k] = { ...s, unit: u }))} />
            <select value={s.from ?? (s.value !== undefined ? '#value' : '')} onChange={(e) => set((y) => {
              const v = e.target.value;
              y.symbols[k] = v === '#value' ? { quantity: s.quantity, unit: s.unit, value: s.value ?? 0 } : { quantity: s.quantity, unit: s.unit, from: v || undefined };
            })}>
              <option value="">Source…</option>
              <option value="#value">Fixed value</option>
              {m.variables.map((v) => (
                <option key={v.id} value={`var:${v.id}`}>{v.label || v.id}</option>
              ))}
            </select>
            {s.from === undefined && s.value !== undefined && <Num value={s.value} onChange={(n) => set((y) => void (y.symbols[k] = { ...s, value: n ?? 0 }))} />}
            <RemoveButton what={k} onClick={() => set((y) => void delete y.symbols[k])} />
          </div>
        );
      })}
      <AddSymbol taken={symbolNames} onAdd={(name) => set((y) => void (y.symbols[name] = { quantity: 'length', unit: 'm' }))} />
      <h5>Assumptions</h5>
      <StringList items={x.assumptions} addLabel="Assumption" onChange={(a) => set((y) => void (y.assumptions = a))} />
      <RemoveButton what={x.label || x.id} onClick={() => update((d) => void d.models.splice(i, 1))} />
    </div>
  );
}

function InterpretBlock({ m, update, ctx }: Props) {
  return (
    <>
      <h4>Analysis steps</h4>
      {ctx.operators.length === 0 && <p className="st-note">Steps are read-only right now.</p>}
      <div className="st-list">
        {m.analysis.map((n, i) => (
          <NodeRow key={i} m={m} n={n} i={i} update={update} ops={ctx.operators} />
        ))}
        {ctx.operators.length > 0 && (
          <button type="button" className="st-add" onClick={() => update((d) => void d.analysis.push({ id: uniqueId('step', d.analysis.map((n) => n.id)), op: ctx.operators[0]!.id, inputs: {}, params: {} }))}>
            + Analysis step
          </button>
        )}
      </div>
      <h4>Model</h4>
      <div className="st-list">
        {m.models.map((x, i) => (
          <ModelRow key={i} m={m} x={x} i={i} update={update} />
        ))}
        <button type="button" className="st-add" onClick={() => update((d) => void d.models.push({ id: uniqueId('model', d.models.map((x) => x.id)), label: '', expression: '', output: { symbol: 'y', quantity: 'length', unit: 'm' }, symbols: {}, assumptions: [] }))}>
          + Model
        </button>
      </div>
    </>
  );
}

// ---- show ---------------------------------------------------------------------------------------

function PlotRow({ m, p, i, update }: { m: Manifest; p: PlotSpec; i: number; update: Update }) {
  const set = (fn: (y: PlotSpec) => void) => update((d) => fn(d.visualization.plots[i]!));
  const refs = refOptions(m, m.analysis.length);
  const yOptions = refs.filter((r) => !r.value.startsWith('model:'));
  return (
    <div className="st-card">
      <div className="st-grid">
        <Field label="Plot title">
          <Text value={p.title} onChange={(v) => set((y) => void (y.title = v))} />
        </Field>
        <Field label="Kind">
          <Select value={p.kind} options={['timeseries', 'scatter', 'bar', 'heatmap', 'spectrum'] as const} onChange={(k) => set((y) => void (y.kind = k))} />
        </Field>
        <Field label="Horizontal axis">
          <select value={p.x} onChange={(e) => set((y) => void (y.x = e.target.value))}>
            <option value="t">Time</option>
            {refs.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
      </div>
      <fieldset className="st-channels">
        <legend>Plotted values</legend>
        {yOptions.map((r) => (
          <label key={r.value} className="st-check">
            <input type="checkbox" checked={p.y.includes(r.value)} onChange={(e) => set((y) => void (y.y = e.target.checked ? [...y.y, r.value] : y.y.filter((v) => v !== r.value)))} />
            <span>{r.label}</span>
          </label>
        ))}
        {m.models.map((x) => (
          <label key={x.id} className="st-check">
            <input type="checkbox" checked={p.overlays.includes(`model:${x.id}`)} onChange={(e) => set((y) => void (y.overlays = e.target.checked ? [...y.overlays, `model:${x.id}`] : y.overlays.filter((v) => v !== `model:${x.id}`)))} />
            <span>Model overlay: {x.label || x.id}</span>
          </label>
        ))}
      </fieldset>
      <RemoveButton what={p.title || p.id} onClick={() => update((d) => void d.visualization.plots.splice(i, 1))} />
    </div>
  );
}

function ShowBlock({ m, update, ctx }: Props) {
  return (
    <>
      <div className="st-grid">
        <Field label="Scene">
          <Select value={m.visualization.scene} options={ctx.scenes} onChange={(s) => update((d) => void (d.visualization.scene = s))} />
        </Field>
      </div>
      <h4>Plots</h4>
      <div className="st-list">
        {m.visualization.plots.map((p, i) => (
          <PlotRow key={i} m={m} p={p} i={i} update={update} />
        ))}
        <button type="button" className="st-add" onClick={() => update((d) => void d.visualization.plots.push({ id: uniqueId('plot', d.visualization.plots.map((p) => p.id)), title: '', kind: 'timeseries', x: 't', y: [], overlays: [] }))}>
          + Plot
        </button>
      </div>
      <h4>Learner prompts</h4>
      <StringList items={m.learner.prompts} addLabel="Prompt" placeholder="A question students answer while working" onChange={(x) => update((d) => void (d.learner.prompts = x))} />
      <h4>Hints</h4>
      <StringList items={m.learner.hints} addLabel="Hint" onChange={(x) => update((d) => void (d.learner.hints = x))} />
    </>
  );
}

function RepeatBlock({ m, update }: Props) {
  const changing = m.variables.filter((v) => v.role === 'independent').map((v) => v.id);
  const t = m.acquisition.trials;
  return (
    <>
      <div className="st-list">
        {t.conditions.map((c, i) => {
          const v = m.variables.find((x) => x.id === c.variable);
          return (
            <div className="st-card" key={i}>
              <div className="st-grid">
                <Field label="Variable">
                  <Select value={c.variable || undefined} options={changing} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.variable = x))} />
                </Field>
                <Field label={`Values${v ? ` (${v.unit})` : ''}`}>
                  <CsvNumbers value={c.values} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.values = x))} />
                </Field>
                <Field label="Entered">
                  <Select value={c.entered} options={['manual', 'preset'] as const} labels={{ manual: 'By students', preset: 'Preset' }} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.entered = x))} />
                </Field>
              </div>
              <RemoveButton what="condition" onClick={() => update((d) => void d.acquisition.trials.conditions.splice(i, 1))} />
            </div>
          );
        })}
        <button type="button" className="st-add" disabled={!changing.length} onClick={() => update((d) => void d.acquisition.trials.conditions.push({ variable: changing[0]!, entered: 'manual' }))}>
          + Trial condition
        </button>
        {!changing.length && <p className="st-note">Add a variable under “What changes” first.</p>}
      </div>
      <div className="st-grid">
        <Field label="Repeats per condition">
          <Num value={t.repeats} min={1} step={1} onChange={(x) => update((d) => void (d.acquisition.trials.repeats = Math.max(1, Math.round(x ?? 1))))} />
        </Field>
      </div>
    </>
  );
}

export const BLOCK_EDITORS: Record<BlockId, (p: Props) => JSX.Element> = {
  question: QuestionBlock,
  changes: ChangesBlock,
  measure: MeasureBlock,
  fixed: FixedBlock,
  collect: CollectBlock,
  interpret: InterpretBlock,
  show: ShowBlock,
  repeat: RepeatBlock,
};
