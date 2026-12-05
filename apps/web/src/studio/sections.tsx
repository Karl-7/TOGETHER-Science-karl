// The six authoring sections, grouped by teaching intent. Each edits its own slice of the draft
// directly; nothing here needs YAML. Every control carries the manifest path it edits.
import { useState, type ReactNode } from 'react';
import type { AnalysisNode, ModelSpec, PlotSpec, QuantityKind, RequiredCapability, Variable, SceneBinding } from '@together/protocol';
import { QuantityKind as QuantityKinds } from '@together/protocol';
import { useT, type TFunction } from '../i18n';
import { compiler, sceneTargets, type ChannelChoice, type OperatorInfo } from './compat';
import { AddButton, CsvList, Field, IdField, Issues, Num, Row, Select, StringList, Text } from './fields';
import { studioMessages } from './messages';
import { UNIT_CHOICES, type Manifest, type SectionId } from './model';

type T = TFunction<typeof studioMessages>;
export type Update = (fn: (d: Manifest) => void) => void;
export interface SectionCtx {
  channels: ChannelChoice[];
  channelsFrom: 'station' | 'registry';
  operators: OperatorInfo[];
  scenes: string[];
}
interface Props {
  m: Manifest;
  update: Update;
  ctx: SectionCtx;
}

const KINDS = QuantityKinds.options;

function uniqueId(base: string, taken: string[]): string {
  let i = 1;
  while (taken.includes(`${base}${i}`)) i++;
  return `${base}${i}`;
}
const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'x';

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="st-sub" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

// -------------------------------------------------------------------------------------------------
// Variables
// -------------------------------------------------------------------------------------------------

function requiredChannels(m: Manifest): string[] {
  return [...new Set(m.apparatus.requires.flatMap((r) => r.accepts))];
}

function roleLabels(t: T): Record<Variable['role'], string> {
  return { independent: t('role.independent'), dependent: t('role.dependent'), observed: t('role.observed'), controlled: t('role.controlled') };
}

function VariableRow({ m, v, i, update, ctx }: { m: Manifest; v: Variable; i: number; update: Update; ctx: SectionCtx }) {
  const t = useT(studioMessages);
  const set = (fn: (x: Variable) => void) => update((d) => fn(d.variables[i]!));
  const p = `/variables/${i}`;
  const unitOptions = UNIT_CHOICES[v.quantity] ?? ['1'];
  const sourceKinds = ['channel', 'manual', 'derived', 'model', 'condition'] as const;
  const s = v.source;
  const chLabel = (id: string) => ctx.channels.find((c) => c.id === id)?.label ?? id;
  const channelLabels = Object.fromEntries(requiredChannels(m).map((id) => [id, chLabel(id)]));
  return (
    <Row
      path={p}
      name={v.label || t('f.unnamed')}
      onRemove={() => update((d) => void d.variables.splice(i, 1))}
      id={<IdField path={`${p}/id`} label={t('f.shortId')} value={v.id} onChange={(x) => set((y) => void (y.id = toId(x)))} />}
    >
      <div className="st-grid">
        <Field path={`${p}/label`} label={t('f.name')} wide>
          <Text
            value={v.label}
            onChange={(x) => set((y) => {
              // A new variable takes its short id from its first name.
              if (/^(changed|measured|fixed)\d+$/.test(y.id) && x.trim()) y.id = toId(x).slice(0, 32);
              y.label = x;
            })}
          />
        </Field>
        <Field path={`${p}/quantity`} label={t('f.quantity')}>
          <Select<QuantityKind>
            value={v.quantity}
            options={KINDS}
            onChange={(k) => set((y) => {
              y.quantity = k;
              if (!(UNIT_CHOICES[k] ?? []).includes(y.unit)) y.unit = UNIT_CHOICES[k]?.[0] ?? '1';
            })}
          />
        </Field>
        <Field path={`${p}/unit`} label={t('f.unit')}>
          <Select value={v.unit} options={unitOptions} onChange={(u) => set((y) => void (y.unit = u))} />
        </Field>
        <Field path={`${p}/source`} label={t('f.comesFrom')}>
          <Select
            value={s.kind}
            options={sourceKinds}
            labels={{ channel: t('src.channel'), manual: t('src.manual'), derived: t('src.derived'), model: t('src.model'), condition: t('src.condition') }}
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
          <Field path={`${p}/source/capability`} label={t('f.channel')} hint={requiredChannels(m).length ? undefined : t('f.channelHint')}>
            <Select value={s.capability || undefined} options={requiredChannels(m)} labels={channelLabels} onChange={(c) => set((y) => void (y.source = { kind: 'channel', capability: c }))} />
          </Field>
        )}
        {s.kind === 'manual' && (
          <>
            <Field path={`${p}/source/instrument`} label={t('f.instrument')}>
              <Text value={s.instrument} onChange={(x) => set((y) => void (y.source = { ...s, instrument: x }))} />
            </Field>
            <Field path={`${p}/source/resolution`} label={t('f.resolution')} unit={v.unit}>
              <Num value={s.resolution} onChange={(x) => set((y) => void (y.source = { ...s, resolution: x }))} />
            </Field>
          </>
        )}
        {s.kind === 'derived' && (
          <Field path={`${p}/source/node`} label={t('f.step')}>
            <Select value={s.node || undefined} options={m.analysis.map((n) => n.id)} labels={Object.fromEntries(m.analysis.map((n) => [n.id, n.label || n.id]))} onChange={(x) => set((y) => void (y.source = { kind: 'derived', node: x }))} />
          </Field>
        )}
        {s.kind === 'model' && (
          <Field path={`${p}/source/model`} label={t('f.model')}>
            <Select value={s.model || undefined} options={m.models.map((x) => x.id)} labels={Object.fromEntries(m.models.map((x) => [x.id, x.label || x.id]))} onChange={(x) => set((y) => void (y.source = { kind: 'model', model: x }))} />
          </Field>
        )}
        <Field path={`${p}/role`} label={t('f.role')}>
          <Select<Variable['role']> value={v.role} options={['independent', 'dependent', 'observed', 'controlled']} labels={roleLabels(t)} onChange={(r) => set((y) => void (y.role = r))} />
        </Field>
      </div>
    </Row>
  );
}

function Variables({ m, update, ctx, roles, make, addLabel, empty }: Props & { roles: Variable['role'][]; make: (m: Manifest) => Variable; addLabel: string; empty?: string }) {
  const rows = m.variables.map((v, i) => ({ v, i })).filter(({ v }) => roles.includes(v.role));
  return (
    <div className="st-list">
      {rows.length === 0 && empty && <p className="st-note">{empty}</p>}
      {rows.map(({ v, i }) => (
        <VariableRow key={i} m={m} v={v} i={i} update={update} ctx={ctx} />
      ))}
      <AddButton onClick={() => update((d) => void d.variables.push(make(d)))}>{addLabel}</AddButton>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 1. Question and learner experience
// -------------------------------------------------------------------------------------------------

function QuestionSection({ m, update }: Props) {
  const t = useT(studioMessages);
  const p = m.learner.prediction;
  return (
    <>
      <div className="st-grid">
        <Field path="/title" label={t('f.title')} wide>
          <Text value={m.title} onChange={(x) => update((d) => void (d.title = x))} />
        </Field>
        <Field path="/learning/question" label={t('f.question')} wide>
          <Text area value={m.learning.question} onChange={(x) => update((d) => void (d.learning.question = x))} />
        </Field>
        <Field path="/learning/objective" label={t('f.objective')} wide>
          <Text area value={m.learning.objective} onChange={(x) => update((d) => void (d.learning.objective = x))} />
        </Field>
        <Field path="/summary" label={t('f.summary')} wide>
          <Text area value={m.summary} onChange={(x) => update((d) => void (d.summary = x))} />
        </Field>
        <Field path="/family" label={t('f.subject')}>
          <Select
            value={m.family}
            options={['mechanics', 'kinematics', 'optics-sensing', 'acoustics', 'thermal', 'environment', 'computing', 'engineering', 'other'] as const}
            labels={{ mechanics: t('fam.mechanics'), kinematics: t('fam.kinematics'), 'optics-sensing': t('fam.optics'), acoustics: t('fam.acoustics'), thermal: t('fam.thermal'), environment: t('fam.environment'), computing: t('fam.computing'), engineering: t('fam.engineering'), other: t('fam.other') }}
            onChange={(x) => update((d) => void (d.family = x))}
          />
        </Field>
        <Field path="/learning/mode" label={t('f.mode')}>
          <Select
            value={m.learning.mode}
            options={['guided', 'inquiry', 'mystery', 'demonstration'] as const}
            labels={{ guided: t('mode.guided'), inquiry: t('mode.inquiry'), mystery: t('mode.mystery'), demonstration: t('mode.demonstration') }}
            onChange={(x) => update((d) => void (d.learning.mode = x))}
          />
        </Field>
      </div>
      <Sub title={t('sub.prediction')}>
        <div className="st-grid">
          <Field path="/learner/prediction" label={t('f.predictionPrompt')} wide>
            <Text
              value={p?.prompt}
              onChange={(x) => update((d) => void (d.learner.prediction = x ? { kind: 'choice', ...d.learner.prediction, prompt: x } : undefined))}
            />
          </Field>
          {p && (
            <Field path="/learner/prediction/kind" label={t('f.answerType')}>
              <Select value={p.kind} options={['choice', 'value', 'sketch'] as const} labels={{ choice: t('ans.choice'), value: t('ans.value'), sketch: t('ans.sketch') }} onChange={(k) => update((d) => void (d.learner.prediction!.kind = k))} />
            </Field>
          )}
          {p?.kind === 'value' && (
            <Field path="/learner/prediction/unit" label={t('f.unit')}>
              <Text value={p.unit} onChange={(u) => update((d) => void (d.learner.prediction!.unit = u))} />
            </Field>
          )}
        </div>
        {p?.kind === 'choice' && (
          <StringList path="/learner/prediction/choices" items={p.choices ?? []} itemLabel={t('f.choice')} addLabel={t('f.addChoice')} onChange={(c) => update((d) => void (d.learner.prediction!.choices = c))} />
        )}
      </Sub>
      <Sub title={t('sub.prompts')}>
        <StringList area path="/learner/prompts" items={m.learner.prompts} itemLabel={t('f.prompt')} addLabel={t('f.addPrompt')} onChange={(x) => update((d) => void (d.learner.prompts = x))} />
      </Sub>
      <Sub title={t('sub.hints')}>
        <StringList area path="/learner/hints" items={m.learner.hints} itemLabel={t('f.hint')} addLabel={t('f.addHint')} onChange={(x) => update((d) => void (d.learner.hints = x))} />
      </Sub>
      <div className="st-grid">
        <Field path="/learner/conclusion" label={t('f.conclusion')} wide>
          <Text area value={m.learner.conclusion} onChange={(x) => update((d) => void (d.learner.conclusion = x || undefined))} />
        </Field>
        <Field path="/id" label={t('f.experimentId')} hint={t('f.experimentIdHint')} wide>
          <Text value={m.id} mono onChange={(x) => update((d) => void (d.id = x.toLowerCase().replace(/[^a-z0-9.-]/g, '')))} />
        </Field>
      </div>
    </>
  );
}

// -------------------------------------------------------------------------------------------------
// 2. Apparatus: instrument channels, objects, setup, safety
// -------------------------------------------------------------------------------------------------

function channelText(t: T, c: ChannelChoice): string {
  return [c.unit, c.rateHz ? t('ch.rate', { hz: c.rateHz }) : undefined, c.evidence === 'unknown' ? t('ch.unverified') : undefined].filter(Boolean).join(', ');
}

function RequirementRow({ r, i, update, ctx }: { r: RequiredCapability; i: number; update: Update; ctx: SectionCtx }) {
  const t = useT(studioMessages);
  const set = (fn: (x: RequiredCapability) => void) => update((d) => fn(d.apparatus.requires[i]!));
  const p = `/apparatus/requires/${i}`;
  const first = ctx.channels.find((c) => c.id === r.accepts[0]);
  const modules = [...new Set(ctx.channels.map((c) => c.module))];
  const remaining = ctx.channels.filter((c) => !r.accepts.includes(c.id));
  return (
    <Row
      path={p}
      name={first?.label ?? r.accepts[0] ?? t('f.requirement', { n: i + 1 })}
      onRemove={() => update((d) => void d.apparatus.requires.splice(i, 1))}
      id={<IdField path={`${p}/id`} label={t('f.requirementId')} value={r.id} onChange={(x) => set((y) => void (y.id = x.replace(/[^A-Za-z0-9_.-]/g, '')))} />}
    >
      <div className="st-list" data-path={`${p}/accepts`}>
        <Issues path={`${p}/accepts`} />
        <ul className="st-accepts" aria-label={t('f.acceptedChannels')}>
          {r.accepts.map((a, j) => {
            const c = ctx.channels.find((x) => x.id === a);
            return (
              <li key={a} data-path={`${p}/accepts/${j}`}>
                <span>
                  <strong>{c?.label ?? a}</strong>{' '}
                  <small>{c ? `${c.module}: ${channelText(t, c)}` : t('ch.notHere')}</small>
                  {j > 0 && <small className="st-alt"> {t('ch.alternative')}</small>}
                </span>
                {r.accepts.length > 1 && (
                  <button type="button" className="st-remove" onClick={() => set((y) => void (y.accepts = y.accepts.filter((x) => x !== a)))}>
                    {t('f.remove', { what: c?.label ?? a })}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {remaining.length > 0 && (
          <Field path={`${p}/accepts/-`} label={r.accepts.length ? t('f.addAlternative') : t('f.chooseChannel')}>
            <select className="ts-input ts-input--select" value="" onChange={(e) => e.target.value && set((y) => void (y.accepts = [...y.accepts, e.target.value]))}>
              <option value="">{t('f.choose')}</option>
              {modules.map((mod) => (
                <optgroup key={mod} label={mod}>
                  {remaining.filter((c) => c.module === mod).map((c) => (
                    <option key={c.id} value={c.id}>{c.label} ({channelText(t, c)})</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
        )}
      </div>
      <div className="st-grid">
        <Field path={`${p}/why`} label={t('f.why')} wide>
          <Text value={r.why} onChange={(x) => set((y) => void (y.why = x))} />
        </Field>
        <Field path={`${p}/minRateHz`} label={t('f.minRate')} unit="Hz">
          <Num value={r.minRateHz} min={0} onChange={(x) => set((y) => void (y.minRateHz = x))} />
        </Field>
      </div>
    </Row>
  );
}

function ApparatusSection({ m, update, ctx }: Props) {
  const t = useT(studioMessages);
  return (
    <>
      <Sub title={t('sub.instrument')}>
        {ctx.channelsFrom !== 'station' && <p className="st-note">{t('ch.fromRegistry')}</p>}
        <div className="st-list" data-path="/apparatus/requires">
          <Issues path="/apparatus/requires" />
          {m.apparatus.requires.map((r, i) => (
            <RequirementRow key={i} r={r} i={i} update={update} ctx={ctx} />
          ))}
          {ctx.channels.length > 0 && (
            <AddButton onClick={() => update((d) => void d.apparatus.requires.push({ id: uniqueId('channel', d.apparatus.requires.map((r) => r.id)), accepts: [], why: '' }))}>
              {t('f.addChannel')}
            </AddButton>
          )}
        </div>
      </Sub>
      <Sub title={t('sub.objects')}>
        <StringList path="/apparatus/objects" items={m.apparatus.objects} itemLabel={t('f.object')} addLabel={t('f.addObject')} onChange={(x) => update((d) => void (d.apparatus.objects = x))} />
      </Sub>
      <Sub title={t('sub.setup')}>
        <StringList
          path="/apparatus/setup"
          area
          items={m.apparatus.setup.map((s) => s.text)}
          itemLabel={t('f.setupStep')}
          addLabel={t('f.addStep')}
          onChange={(texts) => update((d) => void (d.apparatus.setup = texts.map((text, i) => ({ ...(d.apparatus.setup[i] ?? {}), id: d.apparatus.setup[i]?.id ?? uniqueId('step', d.apparatus.setup.map((x) => x.id)), text }))))}
        />
      </Sub>
      <Sub title={t('sub.safety')}>
        <div className="st-grid">
          <Field path="/safety/scope" label={t('f.safetyScope')} hint={t('f.safetyScopeHint')} wide>
            <Text area value={m.safety.scope} onChange={(x) => update((d) => void (d.safety.scope = x))} />
          </Field>
          <Field path="/safety/supervision" label={t('f.supervision')}>
            <Select value={m.safety.supervision} options={['none', 'teacher-present', 'teacher-led'] as const} labels={{ none: t('sup.none'), 'teacher-present': t('sup.present'), 'teacher-led': t('sup.led') }} onChange={(x) => update((d) => void (d.safety.supervision = x))} />
          </Field>
        </div>
        <StringList path="/safety/stopConditions" items={m.safety.stopConditions} itemLabel={t('f.stopCondition')} addLabel={t('f.addStopCondition')} onChange={(x) => update((d) => void (d.safety.stopConditions = x))} />
      </Sub>
    </>
  );
}

// -------------------------------------------------------------------------------------------------
// 3. Procedure: what changes, what stays fixed, trials
// -------------------------------------------------------------------------------------------------

function ProcedureSection(props: Props) {
  const { m, update } = props;
  const t = useT(studioMessages);
  const changing = m.variables.filter((v) => v.role === 'independent');
  const tr = m.acquisition.trials;
  return (
    <>
      <Sub title={t('sub.changes')}>
        <Variables
          {...props}
          roles={['independent']}
          addLabel={t('f.addChanged')}
          empty={t('f.changesEmpty')}
          make={(d) => ({ id: uniqueId('changed', d.variables.map((v) => v.id)), label: '', quantity: 'length', unit: 'mm', role: 'independent', source: { kind: 'condition' } })}
        />
      </Sub>
      <Sub title={t('sub.fixed')}>
        <Variables
          {...props}
          roles={['controlled']}
          addLabel={t('f.addFixed')}
          make={(d) => ({ id: uniqueId('fixed', d.variables.map((v) => v.id)), label: '', quantity: 'other', unit: '1', role: 'controlled', source: { kind: 'manual', instrument: 'ruler' } })}
        />
      </Sub>
      <Sub title={t('sub.trials')}>
        <div className="st-list" data-path="/acquisition/trials/conditions">
          <Issues path="/acquisition/trials/conditions" />
          {tr.conditions.map((c, i) => {
            const v = m.variables.find((x) => x.id === c.variable);
            const p = `/acquisition/trials/conditions/${i}`;
            return (
              <Row key={i} path={p} name={t('f.condition', { n: i + 1 })} onRemove={() => update((d) => void d.acquisition.trials.conditions.splice(i, 1))}>
                <div className="st-grid">
                  <Field path={`${p}/variable`} label={t('f.variable')}>
                    <Select value={c.variable || undefined} options={changing.map((x) => x.id)} labels={Object.fromEntries(changing.map((x) => [x.id, x.label || x.id]))} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.variable = x))} />
                  </Field>
                  <Field path={`${p}/values`} label={t('f.values')} unit={v?.unit} hint={t('f.valuesHint')}>
                    <CsvList<number> numeric value={c.values} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.values = x))} />
                  </Field>
                  <Field path={`${p}/entered`} label={t('f.entered')}>
                    <Select value={c.entered} options={['manual', 'preset'] as const} labels={{ manual: t('ent.manual'), preset: t('ent.preset') }} onChange={(x) => update((d) => void (d.acquisition.trials.conditions[i]!.entered = x))} />
                  </Field>
                </div>
              </Row>
            );
          })}
          <AddButton disabled={!changing.length} onClick={() => update((d) => void d.acquisition.trials.conditions.push({ variable: changing[0]!.id, entered: 'manual' }))}>
            {t('f.addCondition')}
          </AddButton>
          {!changing.length && <p className="st-note">{t('f.conditionNeedsVariable')}</p>}
        </div>
        <div className="st-grid">
          <Field path="/acquisition/trials/repeats" label={t('f.repeats')}>
            <Num value={tr.repeats} min={1} step={1} onChange={(x) => update((d) => void (d.acquisition.trials.repeats = Math.max(1, Math.round(x ?? 1))))} />
          </Field>
          <Field path="/acquisition/durationS" label={t('f.duration')} unit="s">
            <Num value={m.acquisition.durationS} min={0} onChange={(x) => update((d) => void (d.acquisition.durationS = x ?? 0))} />
          </Field>
        </div>
      </Sub>
    </>
  );
}

// -------------------------------------------------------------------------------------------------
// 4. Measurement
// -------------------------------------------------------------------------------------------------

function MeasurementSection(props: Props) {
  const { m, update, ctx } = props;
  const t = useT(studioMessages);
  return (
    <>
      <Variables
        {...props}
        roles={['dependent', 'observed']}
        addLabel={t('f.addMeasured')}
        empty={t('f.measuredEmpty')}
        make={(d) => {
          const cap = requiredChannels(d)[0];
          const ch = ctx.channels.find((c) => c.id === cap);
          const kind = (ch && KINDS.includes(ch.kind as QuantityKind) ? ch.kind : 'length') as QuantityKind;
          const taken = d.variables.map((v) => v.id);
          const fromLabel = ch ? toId(ch.label).slice(0, 32) : '';
          return { id: fromLabel && !taken.includes(fromLabel) ? fromLabel : uniqueId('measured', taken), label: ch?.label ?? '', quantity: kind, unit: ch?.unit ?? UNIT_CHOICES[kind][0]!, role: 'dependent', source: cap ? { kind: 'channel', capability: cap } : { kind: 'manual', instrument: 'ruler' } };
        }}
      />
      <div className="st-grid">
        <Field path="/acquisition/minRateHz" label={t('f.sampleRate')} unit="Hz">
          <Num value={m.acquisition.minRateHz} min={0} onChange={(x) => update((d) => void (d.acquisition.minRateHz = x || undefined))} />
        </Field>
        <Field path="/acquisition/missingData" label={t('f.missing')}>
          <Select value={m.acquisition.missingData} options={['flag', 'flag-and-exclude'] as const} labels={{ flag: t('miss.flag'), 'flag-and-exclude': t('miss.exclude') }} onChange={(x) => update((d) => void (d.acquisition.missingData = x))} />
        </Field>
      </div>
    </>
  );
}

// -------------------------------------------------------------------------------------------------
// 5. Analysis
// -------------------------------------------------------------------------------------------------

function refOptions(m: Manifest, beforeNode: number, t: T): { value: string; label: string }[] {
  return [
    ...m.variables.map((v) => ({ value: `var:${v.id}`, label: t('ref.var', { name: v.label || v.id }) })),
    ...m.analysis.slice(0, beforeNode).map((n) => ({ value: `node:${n.id}`, label: t('ref.step', { name: n.label || n.id }) })),
    ...m.models.map((x) => ({ value: `model:${x.id}`, label: t('ref.model', { name: x.label || x.id }) })),
  ];
}

function RefSelect({ value, refs, onChange, ...rest }: { value: string; refs: { value: string; label: string }[]; onChange: (v: string) => void } & Record<string, unknown>) {
  const t = useT(studioMessages);
  return (
    <select {...rest} className="ts-input ts-input--select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('f.choose')}</option>
      {value && !refs.some((r) => r.value === value) && <option value={value}>{t('ref.missing', { ref: value })}</option>}
      {refs.map((r) => (
        <option key={r.value} value={r.value}>{r.label}</option>
      ))}
    </select>
  );
}

interface ZodLike {
  _def?: { typeName?: string; innerType?: ZodLike; type?: ZodLike; values?: string[]; shape?: () => Record<string, ZodLike>; defaultValue?: () => unknown };
  shape?: Record<string, ZodLike>;
  description?: string;
}
function unwrap(z: ZodLike): { base: ZodLike; def?: unknown } {
  let cur = z, def: unknown;
  while (cur?._def?.innerType) {
    if (cur._def.typeName === 'ZodDefault') def = cur._def.defaultValue?.();
    cur = cur._def.innerType;
  }
  return { base: cur, def };
}

function ParamsForm({ path, schema, value, onChange }: { path: string; schema: unknown; value: Record<string, unknown>; onChange: (v: Record<string, unknown>) => void }) {
  const z = schema as ZodLike | undefined;
  const shape = z?.shape ?? z?._def?.shape?.();
  if (!shape) return null;
  const entries = Object.entries(shape);
  if (!entries.length) return null;
  return (
    <div className="st-grid">
      {entries.map(([k, f]) => {
        const { base, def } = unwrap(f);
        const tn = base?._def?.typeName;
        const cur = value[k];
        const set = (v: unknown) => {
          const next = { ...value };
          if (v === undefined || v === '') delete next[k];
          else next[k] = v;
          onChange(next);
        };
        const label = (f.description ?? base.description ?? k).toString();
        const p = `${path}/${k}`;
        return tn === 'ZodBoolean' ? (
          <div className="st-f" data-path={p} key={k}>
            <label className="st-check">
              <input type="checkbox" checked={cur === undefined ? def === true : cur === true} onChange={(e) => set(e.target.checked)} />
              <span>{label}</span>
            </label>
            <Issues path={p} />
          </div>
        ) : (
          <Field key={k} path={p} label={label}>
            {tn === 'ZodNumber' ? (
              <Num value={typeof cur === 'number' ? cur : undefined} placeholder={def === undefined ? undefined : String(def)} onChange={set} />
            ) : tn === 'ZodArray' ? (
              <CsvList<string | number> numeric={base._def?.type?._def?.typeName === 'ZodNumber'} value={Array.isArray(cur) ? (cur as (string | number)[]) : undefined} onChange={set} />
            ) : tn === 'ZodEnum' ? (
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
  const t = useT(studioMessages);
  const op = ops.find((o) => o.id === n.op);
  const inputs = op?.inputs ?? Object.keys(n.inputs);
  const refs = refOptions(m, i, t);
  const set = (fn: (x: AnalysisNode) => void) => update((d) => fn(d.analysis[i]!));
  const p = `/analysis/${i}`;
  return (
    <Row
      path={p}
      name={n.label || op?.label || n.op}
      onRemove={() => update((d) => void d.analysis.splice(i, 1))}
      id={<IdField path={`${p}/id`} label={t('f.stepId')} value={n.id} onChange={(x) => set((y) => void (y.id = toId(x)))} />}
    >
      <div className="st-grid">
        <Field path={`${p}/op`} label={t('f.operation')} hint={op?.description}>
          <select className="ts-input ts-input--select" value={n.op} onChange={(e) => set((y) => { y.op = e.target.value; y.params = {}; })}>
            {!op && <option value={n.op}>{t('f.notVetted', { op: n.op })}</option>}
            {ops.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </Field>
        <Field path={`${p}/label`} label={t('f.stepLabel')}>
          <Text value={n.label} onChange={(x) => set((y) => void (y.label = x || undefined))} />
        </Field>
        {inputs.map((name) => (
          <Field key={name} path={`${p}/inputs/${name}`} label={t('f.input', { name })}>
            <RefSelect value={n.inputs[name] ?? ''} refs={refs} onChange={(v) => set((y) => void (y.inputs = { ...y.inputs, [name]: v }))} />
          </Field>
        ))}
      </div>
      {op?.params ? <ParamsForm path={`${p}/params`} schema={op.params} value={n.params} onChange={(v) => set((y) => void (y.params = v))} /> : null}
    </Row>
  );
}

/** Instant unit feedback for a model, using the compiler's own expression grammar. */
export function modelUnitCheck(x: ModelSpec): { ok: boolean; result?: string } | undefined {
  const check = compiler.checkExpressionDimensions;
  if (!check || !x.expression.trim()) return undefined;
  const units: Record<string, string> = Object.create(null);
  for (const [k, s] of Object.entries(x.symbols)) units[k] = s.unit;
  try {
    const r = check(x.expression, units);
    return r.issues.length ? { ok: false } : { ok: true, result: r.unit };
  } catch {
    return { ok: false };
  }
}

function ModelRow({ m, x, i, update }: { m: Manifest; x: ModelSpec; i: number; update: Update }) {
  const t = useT(studioMessages);
  const set = (fn: (y: ModelSpec) => void) => update((d) => fn(d.models[i]!));
  const p = `/models/${i}`;
  const check = modelUnitCheck(x);
  const symbolNames = Object.keys(x.symbols);
  return (
    <Row
      path={p}
      name={x.label || t('f.model')}
      onRemove={() => update((d) => void d.models.splice(i, 1))}
      id={<IdField path={`${p}/id`} label={t('f.modelId')} value={x.id} onChange={(v) => set((y) => void (y.id = toId(v)))} />}
    >
      <div className="st-grid">
        <Field path={`${p}/label`} label={t('f.modelName')} wide>
          <Text value={x.label} onChange={(v) => set((y) => void (y.label = v))} />
        </Field>
        <Field path={`${p}/expression`} label={t('f.expression', { symbol: x.output.symbol || 'y' })} wide hint={check?.ok ? t('f.unitsAgree', { unit: check.result ?? '' }) : t('f.expressionHint')}>
          <Text area mono value={x.expression} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(v) => set((y) => void (y.expression = v))} />
        </Field>
        <Field path={`${p}/output/symbol`} label={t('f.resultSymbol')}>
          <Text value={x.output.symbol} mono onChange={(v) => set((y) => void (y.output.symbol = v))} />
        </Field>
        <Field path={`${p}/output/quantity`} label={t('f.resultQuantity')}>
          <Select<QuantityKind> value={x.output.quantity} options={KINDS} onChange={(k) => set((y) => { y.output.quantity = k; y.output.unit = UNIT_CHOICES[k][0]!; })} />
        </Field>
        <Field path={`${p}/output/unit`} label={t('f.resultUnit')}>
          <Select value={x.output.unit} options={UNIT_CHOICES[x.output.quantity]} onChange={(u) => set((y) => void (y.output.unit = u))} />
        </Field>
      </div>
      <Sub title={t('sub.symbols')}>
        <div className="st-list" data-path={`${p}/symbols`}>
          <Issues path={`${p}/symbols`} />
          {symbolNames.map((k) => {
            const s = x.symbols[k]!;
            const sp = `${p}/symbols/${k}`;
            return (
              <Row key={k} path={sp} name={t('f.symbol', { name: k })} onRemove={() => set((y) => void delete y.symbols[k])}>
                <div className="st-grid">
                  <Field path={`${sp}/quantity`} label={t('f.quantity')}>
                    <Select<QuantityKind> value={s.quantity} options={KINDS} onChange={(q) => set((y) => void (y.symbols[k] = { ...s, quantity: q, unit: UNIT_CHOICES[q][0]! }))} />
                  </Field>
                  <Field path={`${sp}/unit`} label={t('f.unit')}>
                    <Select value={s.unit} options={UNIT_CHOICES[s.quantity]} onChange={(u) => set((y) => void (y.symbols[k] = { ...s, unit: u }))} />
                  </Field>
                  <Field path={`${sp}/from`} label={t('f.valueFrom')}>
                    <select
                      className="ts-input ts-input--select"
                      value={s.from ?? (s.value !== undefined ? '#value' : '')}
                      onChange={(e) => set((y) => {
                        const v = e.target.value;
                        y.symbols[k] = v === '#value' ? { quantity: s.quantity, unit: s.unit, value: s.value ?? 0 } : { quantity: s.quantity, unit: s.unit, from: v || undefined };
                      })}
                    >
                      <option value="">{t('f.choose')}</option>
                      <option value="#value">{t('f.fixedValue')}</option>
                      {m.variables.map((v) => (
                        <option key={v.id} value={`var:${v.id}`}>{v.label || v.id}</option>
                      ))}
                    </select>
                  </Field>
                  {s.from === undefined && s.value !== undefined && (
                    <Field path={`${sp}/value`} label={t('f.value')} unit={s.unit}>
                      <Num value={s.value} onChange={(n) => set((y) => void (y.symbols[k] = { ...s, value: n ?? 0 }))} />
                    </Field>
                  )}
                </div>
              </Row>
            );
          })}
          <AddSymbol taken={symbolNames} onAdd={(name) => set((y) => void (y.symbols[name] = { quantity: 'length', unit: 'm' }))} />
        </div>
      </Sub>
      <Sub title={t('sub.assumptions')}>
        <StringList path={`${p}/assumptions`} items={x.assumptions} itemLabel={t('f.assumption')} addLabel={t('f.addAssumption')} onChange={(a) => set((y) => void (y.assumptions = a))} />
      </Sub>
    </Row>
  );
}

function AddSymbol({ taken, onAdd }: { taken: string[]; onAdd: (name: string) => void }) {
  const t = useT(studioMessages);
  const [name, setName] = useState('');
  const reserved = ['pi', 'e', '__proto__', 'constructor', 'prototype'];
  const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !taken.includes(name) && !reserved.includes(name);
  return (
    <div className="st-addsym">
      <Field path="" label={t('f.newSymbol')}>
        <Text value={name} mono onChange={(v) => setName(v.trim())} />
      </Field>
      <AddButton disabled={!valid} onClick={() => { onAdd(name); setName(''); }}>{t('f.addSymbol')}</AddButton>
    </div>
  );
}

function AnalysisSection({ m, update, ctx }: Props) {
  const t = useT(studioMessages);
  return (
    <>
      <Sub title={t('sub.steps')}>
        <div className="st-list" data-path="/analysis">
          {m.analysis.length === 0 && <p className="st-note">{t('f.stepsEmpty')}</p>}
          {m.analysis.map((n, i) => (
            <NodeRow key={i} m={m} n={n} i={i} update={update} ops={ctx.operators} />
          ))}
          {ctx.operators.length > 0 ? (
            <AddButton onClick={() => update((d) => void d.analysis.push({ id: uniqueId('step', d.analysis.map((n) => n.id)), op: ctx.operators[0]!.id, inputs: {}, params: {} }))}>
              {t('f.addStep')}
            </AddButton>
          ) : (
            <p className="st-note">{t('f.stepsReadOnly')}</p>
          )}
        </div>
      </Sub>
      <Sub title={t('sub.models')}>
        <div className="st-list" data-path="/models">
          {m.models.map((x, i) => (
            <ModelRow key={i} m={m} x={x} i={i} update={update} />
          ))}
          <AddButton onClick={() => update((d) => void d.models.push({ id: uniqueId('model', d.models.map((x) => x.id)), label: '', expression: '', output: { symbol: 'y', quantity: 'length', unit: 'm' }, symbols: {}, assumptions: [] }))}>
            {t('f.addModel')}
          </AddButton>
        </div>
      </Sub>
    </>
  );
}

// -------------------------------------------------------------------------------------------------
// 6. Visualization
// -------------------------------------------------------------------------------------------------

function evidenceLabels(t: T): Record<SceneBinding['evidence'], string> {
  return { measured: t('ev.measured'), derived: t('ev.derived'), predicted: t('ev.predicted'), illustrative: t('ev.illustrative') };
}

function BindingRow({ m, b, i, update }: { m: Manifest; b: SceneBinding; i: number; update: Update }) {
  const t = useT(studioMessages);
  const set = (fn: (y: SceneBinding) => void) => update((d) => fn(d.visualization.bindings[i]!));
  const p = `/visualization/bindings/${i}`;
  const targets = sceneTargets(m.visualization.scene);
  const target = targets.find((x) => x.id === b.target);
  return (
    <Row path={p} name={target?.label ?? b.target ?? t('f.binding')} onRemove={() => update((d) => void d.visualization.bindings.splice(i, 1))}>
      <div className="st-grid">
        <Field path={`${p}/target`} label={t('f.sceneTarget')}>
          {targets.length ? (
            <Select value={b.target || undefined} options={targets.map((x) => x.id)} labels={Object.fromEntries(targets.map((x) => [x.id, x.label]))} onChange={(v) => set((y) => { y.target = v; const tg = targets.find((x) => x.id === v); if (tg?.unit && !y.unit) y.unit = tg.unit; })} />
          ) : (
            <Text value={b.target} mono onChange={(v) => set((y) => void (y.target = v))} />
          )}
        </Field>
        <Field path={`${p}/source`} label={t('f.shows')}>
          <RefSelect value={b.source} refs={refOptions(m, m.analysis.length, t)} onChange={(v) => set((y) => void (y.source = v))} />
        </Field>
        <Field path={`${p}/unit`} label={t('f.unit')}>
          <Text value={b.unit} mono onChange={(v) => set((y) => void (y.unit = v))} />
        </Field>
        <Field path={`${p}/evidence`} label={t('f.evidence')}>
          <Select<SceneBinding['evidence']> value={b.evidence} options={['measured', 'derived', 'predicted', 'illustrative']} labels={evidenceLabels(t)} onChange={(v) => set((y) => void (y.evidence = v))} />
        </Field>
      </div>
    </Row>
  );
}

function PlotRow({ m, pl, i, update }: { m: Manifest; pl: PlotSpec; i: number; update: Update }) {
  const t = useT(studioMessages);
  const set = (fn: (y: PlotSpec) => void) => update((d) => fn(d.visualization.plots[i]!));
  const refs = refOptions(m, m.analysis.length, t);
  const yOptions = refs.filter((r) => !r.value.startsWith('model:'));
  const p = `/visualization/plots/${i}`;
  return (
    <Row path={p} name={pl.title || t('f.plot')} onRemove={() => update((d) => void d.visualization.plots.splice(i, 1))}>
      <div className="st-grid">
        <Field path={`${p}/title`} label={t('f.plotTitle')} wide>
          <Text value={pl.title} onChange={(v) => set((y) => void (y.title = v))} />
        </Field>
        <Field path={`${p}/kind`} label={t('f.plotKind')}>
          <Select value={pl.kind} options={['timeseries', 'scatter', 'bar', 'heatmap', 'spectrum'] as const} labels={{ timeseries: t('plot.timeseries'), scatter: t('plot.scatter'), bar: t('plot.bar'), heatmap: t('plot.heatmap'), spectrum: t('plot.spectrum') }} onChange={(k) => set((y) => void (y.kind = k))} />
        </Field>
        <Field path={`${p}/x`} label={t('f.xAxis')}>
          <select className="ts-input ts-input--select" value={pl.x} onChange={(e) => set((y) => void (y.x = e.target.value))}>
            <option value="t">{t('f.time')}</option>
            {refs.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
      </div>
      <fieldset className="st-channels" data-path={`${p}/y`}>
        <legend>{t('f.plotted')}</legend>
        <Issues path={`${p}/y`} />
        {yOptions.map((r) => (
          <label key={r.value} className="st-check">
            <input type="checkbox" checked={pl.y.includes(r.value)} onChange={(e) => set((y) => void (y.y = e.target.checked ? [...y.y, r.value] : y.y.filter((v) => v !== r.value)))} />
            <span>{r.label}</span>
          </label>
        ))}
        {m.models.map((x) => (
          <label key={x.id} className="st-check">
            <input type="checkbox" checked={pl.overlays.includes(`model:${x.id}`)} onChange={(e) => set((y) => void (y.overlays = e.target.checked ? [...y.overlays, `model:${x.id}`] : y.overlays.filter((v) => v !== `model:${x.id}`)))} />
            <span>{t('f.overlay', { name: x.label || x.id })}</span>
          </label>
        ))}
      </fieldset>
    </Row>
  );
}

function VisualizationSection({ m, update, ctx }: Props) {
  const t = useT(studioMessages);
  return (
    <>
      <div className="st-grid">
        <Field path="/visualization/scene" label={t('f.scene')}>
          <Select
            value={m.visualization.scene}
            options={ctx.scenes}
            labels={{ 'tof-lattice': t('scene.lattice'), pendulum: t('scene.pendulum'), 'linear-track': t('scene.track'), 'sensor-bench': t('scene.bench') }}
            onChange={(s) => update((d) => void (d.visualization.scene = s))}
          />
        </Field>
      </div>
      <Sub title={t('sub.bindings')}>
        <div className="st-list" data-path="/visualization/bindings">
          {m.visualization.bindings.map((b, i) => (
            <BindingRow key={i} m={m} b={b} i={i} update={update} />
          ))}
          <AddButton onClick={() => update((d) => void d.visualization.bindings.push({ target: '', source: '', unit: '', evidence: 'measured' }))}>
            {t('f.addBinding')}
          </AddButton>
        </div>
      </Sub>
      <Sub title={t('sub.plots')}>
        <div className="st-list" data-path="/visualization/plots">
          {m.visualization.plots.map((pl, i) => (
            <PlotRow key={i} m={m} pl={pl} i={i} update={update} />
          ))}
          <AddButton onClick={() => update((d) => void d.visualization.plots.push({ id: uniqueId('plot', d.visualization.plots.map((x) => x.id)), title: '', kind: 'timeseries', x: 't', y: [], overlays: [] }))}>
            {t('f.addPlot')}
          </AddButton>
        </div>
      </Sub>
    </>
  );
}

export const SECTION_EDITORS: Record<SectionId, (p: Props) => JSX.Element> = {
  question: QuestionSection,
  apparatus: ApparatusSection,
  procedure: ProcedureSection,
  measurement: MeasurementSection,
  analysis: AnalysisSection,
  visualization: VisualizationSection,
};
