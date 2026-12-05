// Printable classroom materials generated from the experiment package: setup card, student
// worksheet and teacher notes. Route: /setup/:experimentId?sheet=student|teacher&lang=sv, plus the
// Lab's version parameters (v, from, draft, h). On screen it also shows whether an instrument is
// sending readings and how to get one connected.
import { useEffect, useMemo, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { prettyUnit } from '@together/units';
import type { ExperimentManifest, Variable } from '@together/protocol';
import { Button, Disclosure, Segmented, StatusLine, useCompact, type StatusMode } from '../design';
import { useLocale } from '../i18n';
import { labHref } from '../library/data/manifests';
import { useSourceStatus, useStation } from '../state/station';
import { moduleNeeds, usePrintPackage, type Lang, type PrintPackage } from './source';
import { STRINGS, type Strings } from './strings';
import { SetupDiagram, conditionValues, formatValue } from './Diagram';
import { Markdown } from './markdown';
import { encodeQr } from './qr';
import './print.css';

export type Sheet = 'setup' | 'student' | 'teacher';
const SHEETS: Sheet[] = ['setup', 'student', 'teacher'];
const isSheet = (v: string | null): v is Sheet => !!v && (SHEETS as string[]).includes(v);

export default function SetupCardPage() {
  const { experimentId } = useParams();
  const [params, setParams] = useSearchParams();
  const appLocale = useLocale().locale;
  const state = usePrintPackage(experimentId, params);
  const compact = useCompact();
  const size = compact ? 'md' : 'sm';
  const sheet: Sheet = isSheet(params.get('sheet')) ? (params.get('sheet') as Sheet) : 'setup';
  const hasSv = state.status === 'ready' && !!state.pkg.content.sv;
  const wanted = params.get('lang') === 'sv' || params.get('lang') === 'en' ? (params.get('lang') as Lang) : appLocale;
  const lang: Lang = wanted === 'sv' && (hasSv || state.status !== 'ready') ? 'sv' : 'en';
  const t = STRINGS[lang];

  const setParam = (key: string, value: string, fallback: string) => {
    const next = new URLSearchParams(params);
    if (value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const title = state.status === 'ready' ? state.pkg.manifest.title : '';
  useEffect(() => {
    if (!title) return;
    const prev = document.title;
    document.title = `${title} · ${sheetName(t, sheet)}`;
    return () => {
      document.title = prev;
    };
  }, [title, sheet, t]);

  return (
    <main className="pc-root" lang={lang}>
      <div className="pc-toolbar" role="toolbar" aria-label={t.sheet}>
        <Segmented
          label={t.sheet}
          size={size}
          value={sheet}
          onChange={(v) => setParam('sheet', v, 'setup')}
          options={SHEETS.map((s) => ({ value: s, label: sheetName(t, s) }))}
        />
        {hasSv && (
          <Segmented
            label={t.language}
            size={size}
            value={lang}
            onChange={(v) => setParam('lang', v, appLocale)}
            options={[
              { value: 'en', label: 'English' },
              { value: 'sv', label: 'Svenska' },
            ]}
          />
        )}
        <Button variant="primary" size={size} icon={<Printer />} onClick={() => window.print()} disabled={state.status !== 'ready'}>
          {t.print}
        </Button>
      </div>

      {state.status === 'loading' && <div className="pc-sheet pc-sheet--empty" aria-busy="true" aria-label={t.loading} />}
      {state.status === 'missing' && <p className="pc-sheet pc-sheet--empty">{t.missing}</p>}
      {state.status === 'invalid' && (
        <div className="pc-sheet pc-sheet--empty">
          <p>{t.invalid}</p>
          <ul>
            {state.problems.slice(0, 5).map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
      )}
      {state.status === 'error' && (
        <p className="pc-sheet pc-sheet--empty">
          {state.code === 'version-not-found' ? t.versionMissing : state.code === 'hash-mismatch' ? t.hashMismatch : t.unavailable}
        </p>
      )}
      {state.status === 'ready' && <Station pkg={state.pkg} t={t} compact={compact} />}
      {state.status === 'ready' && (
        <article className="pc-sheet" data-sheet={sheet}>
          <Header m={state.pkg.manifest} t={t} sheet={sheet} />
          {sheet === 'setup' && <SetupCard m={state.pkg.manifest} t={t} />}
          {sheet === 'student' && <StudentSheet m={state.pkg.manifest} t={t} />}
          {sheet === 'teacher' && <TeacherNotes pkg={state.pkg} lang={lang} t={t} />}
          <Footer pkg={state.pkg} t={t} />
        </article>
      )}
    </main>
  );
}

/** Screen only: is an instrument sending readings, and what to do when it is not. Never printed. */
function Station({ pkg, t, compact }: { pkg: PrintPackage; t: Strings; compact: boolean }) {
  const { instrument, live } = useSourceStatus();
  const refresh = useStation((s) => s.refresh);
  const mode: StatusMode = live ? 'live' : instrument === 'connecting' ? 'checking' : instrument === 'stale' ? 'waiting' : 'none';
  const only = pkg.resolved.rehearsalOnly;
  return (
    <section className="pc-station">
      <StatusLine
        mode={mode}
        action={
          !live ? (
            <Button size="sm" variant="quiet" onClick={() => void refresh()}>
              {t.checkAgain}
            </Button>
          ) : undefined
        }
      />
      {(only || !live) && <p className="pc-station__note">{only ? t.rehearsalOnly : t.rehearsalUntil}</p>}
      <Link className="pc-open" to={labHref(pkg.resolved)}>
        {t.open}
      </Link>
      {!live && (
        <Disclosure summary={t.notFound}>
          {compact ? (
            <p>{t.phoneNote}</p>
          ) : (
            <ol className="pc-recover">
              {t.recover.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ol>
          )}
        </Disclosure>
      )}
    </section>
  );
}

function sheetName(t: Strings, s: Sheet): string {
  return s === 'setup' ? t.setupCard : s === 'student' ? t.studentSheet : t.teacherNotes;
}

function Header({ m, t, sheet }: { m: ExperimentManifest; t: Strings; sheet: Sheet }) {
  const meta = [
    m.learning.durationMin ? `${m.learning.durationMin.value} ${t.minutes}` : undefined,
    m.learning.ageBand ? `${t.ages} ${m.learning.ageBand}` : undefined,
  ].filter(Boolean);
  return (
    <header className="pc-head">
      <p className="pc-eyebrow">
        {sheetName(t, sheet)}
        {meta.length > 0 && <span> · {meta.join(' · ')}</span>}
      </p>
      <h1>{m.title}</h1>
      {sheet === 'student' ? (
        <div className="pc-fields">
          {[t.name, t.group, t.date].map((f) => (
            <span key={f} className="pc-field">
              {f}
            </span>
          ))}
        </div>
      ) : null}
      <p className="pc-question">
        <span className="pc-label">{t.question}</span> {m.learning.question}
      </p>
    </header>
  );
}

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`pc-section ${className ?? ''}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Box() {
  return <span className="pc-box" aria-hidden="true" />;
}

function SetupCard({ m, t }: { m: ExperimentManifest; t: Strings }) {
  const needs = moduleNeeds(m);
  const ports = needs.reduce((n, need) => n + (need.modules[0]?.ports ?? 0), 0);
  return (
    <>
      <div className="pc-cols">
        <Section title={t.apparatus}>
          <ul className="pc-checklist">
            {m.apparatus.objects.map((o) => (
              <li key={o}>
                <Box />
                <span>{o}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t.modules}>
          <ul className="pc-plain">
            {needs.map((n) => (
              <li key={n.requirementId}>
                <strong>{n.modules[0]?.name ?? n.capability}</strong>
                {n.minRateHz !== undefined && (
                  <span className="pc-nowrap"> · ≥ {n.minRateHz} Hz</span>
                )}
                {!n.modules.length && <div className="pc-muted">{t.noModule}</div>}
              </li>
            ))}
          </ul>
          {ports > 0 && <p className="pc-muted">{t.portsNote(ports)}</p>}
        </Section>
      </div>
      <Section title={t.diagram} className="pc-keep">
        <SetupDiagram m={m} t={t} />
      </Section>
      <Section title={t.setup}>
        <ol className="pc-steps">
          {m.apparatus.setup.map((s) => (
            <li key={s.id}>
              <p>{s.text}</p>
              {s.check && (
                <p className="pc-check">
                  <Box />
                  <span>
                    <span className="pc-label">{t.check}</span> {s.check}
                  </span>
                </p>
              )}
            </li>
          ))}
        </ol>
      </Section>
      <Section title={t.safety} className="pc-keep">
        <p>{m.safety.scope}</p>
        <p>
          <span className="pc-label">{t.supervision}</span> {t.supervisionLevel[m.safety.supervision] ?? m.safety.supervision}
        </p>
        {m.safety.stopConditions.length > 0 && (
          <>
            <p className="pc-label">{t.stopIf}</p>
            <ul className="pc-stops">
              {m.safety.stopConditions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}

const unitText = (v: Variable) => prettyUnit(v.unit);

/** Columns a student fills in: manual readings and values read off the Lab, never the raw stream. */
export function worksheetColumns(m: ExperimentManifest): Variable[] {
  const conditionIds = new Set(m.acquisition.trials.conditions.map((c) => c.variable));
  return m.variables.filter(
    (v) => !conditionIds.has(v.id) && (v.role === 'observed' || v.role === 'dependent') && v.source.kind !== 'channel' && v.source.kind !== 'model',
  );
}

/** One row per condition value and repeat; at least three rows. */
export function worksheetRows(m: ExperimentManifest): Array<{ values: Array<number | undefined>; trial: number }> {
  const conds = m.acquisition.trials.conditions;
  const repeats = m.acquisition.trials.repeats;
  const first = conds[0];
  const firstValues = first ? conditionValues(m, first.variable) : [];
  const rows: Array<{ values: Array<number | undefined>; trial: number }> = [];
  const groups = firstValues.length ? firstValues : [undefined];
  for (const g of groups) for (let r = 1; r <= repeats; r++) rows.push({ values: conds.map((_, k) => (k === 0 ? g : undefined)), trial: r });
  while (rows.length < 3) rows.push({ values: conds.map(() => undefined), trial: rows.length + 1 });
  return rows;
}

function StudentSheet({ m, t }: { m: ExperimentManifest; t: Strings }) {
  const pred = m.learner.prediction;
  const conds = m.acquisition.trials.conditions.map((c) => m.variables.find((v) => v.id === c.variable)).filter((v): v is Variable => !!v);
  const cols = worksheetColumns(m);
  const rows = worksheetRows(m);
  const instruments = m.variables.filter((v) => v.source.kind === 'manual');
  return (
    <>
      {pred && (
        <Section title={t.prediction} className="pc-keep">
          <p className="pc-prompt">{pred.prompt}</p>
          {pred.kind === 'choice' && pred.choices?.length ? (
            <ul className="pc-checklist pc-checklist--inline">
              {pred.choices.map((c) => (
                <li key={c}>
                  <Box />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          ) : pred.kind === 'value' ? (
            <p className="pc-answer-inline">
              <span className="pc-write pc-write--short" />
              {pred.unit && <span>{prettyUnit(pred.unit)}</span>}
            </p>
          ) : (
            <div className="pc-sketch" aria-hidden="true" />
          )}
          <div className="pc-lines" data-label={t.because}>
            <span className="pc-label">{t.because}</span>
            <span className="pc-write" />
            <span className="pc-write" />
          </div>
        </Section>
      )}
      <Section title={t.data}>
        <table className="pc-table">
          <thead>
            <tr>
              {conds.map((v) => (
                <th key={v.id} scope="col">
                  {v.label}
                  <span className="pc-unit"> ({unitText(v)})</span>
                </th>
              ))}
              <th scope="col">{t.trial}</th>
              {cols.map((v) => (
                <th key={v.id} scope="col">
                  {v.label}
                  <span className="pc-unit"> ({unitText(v)})</span>
                  {v.source.kind === 'derived' && <span className="pc-src">{t.sensorReading}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={r.trial === 1 && i > 0 ? 'pc-group' : undefined}>
                {r.values.map((v, k) => (
                  <td key={k} className="pc-num">
                    {r.trial === 1 && v !== undefined ? formatValue(conds[k]!, v) : ''}
                  </td>
                ))}
                <td className="pc-num">{r.trial}</td>
                {cols.map((v) => (
                  <td key={v.id} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title={t.explanation} className="pc-keep">
        {m.learner.prompts.length > 0 && (
          <ol className="pc-prompts">
            {m.learner.prompts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        )}
        <div className="pc-lines">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="pc-write" />
          ))}
        </div>
      </Section>
      <Section title={t.uncertainty} className="pc-keep">
        {instruments.length > 0 && (
          <ul className="pc-plain pc-instruments">
            {instruments.map((v) => (
              <li key={v.id}>
                {v.label}: {v.source.kind === 'manual' ? v.source.instrument : ''}
                {v.source.kind === 'manual' && v.source.resolution !== undefined && (
                  <span>
                    , {t.resolution} {v.source.resolution} {unitText(v)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <ol className="pc-prompts">
          {t.uncertaintyQs.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
        <div className="pc-lines">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="pc-write" />
          ))}
        </div>
      </Section>
    </>
  );
}

function TeacherNotes({ pkg, lang, t }: { pkg: PrintPackage; lang: Lang; t: Strings }) {
  const src = pkg.content[lang]?.teacher ?? pkg.content.en?.teacher;
  if (!src) return <p className="pc-muted">{t.noTeacher}</p>;
  // The page header already shows the title: drop a leading H1 from the notes.
  const body = src.replace(/^\s*#\s[^\n]*\n/, '');
  return <Markdown source={body} headingShift={0} className="pc-md" />;
}

function QrCode({ text, label }: { text: string; label: string }) {
  const path = useMemo(() => {
    try {
      const m = encodeQr(text);
      let d = '';
      m.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x + 4} ${y + 4}h1v1h-1z`)));
      return { d, size: m.length + 8 };
    } catch {
      return undefined;
    }
  }, [text]);
  if (!path) return null;
  return (
    <svg className="pc-qr" viewBox={`0 0 ${path.size} ${path.size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

function Footer({ pkg, t }: { pkg: PrintPackage; t: Strings }) {
  const m = pkg.manifest;
  const link = `${window.location.origin}${labHref(pkg.resolved)}`;
  return (
    <footer className="pc-foot">
      <dl>
        <div className="pc-foot__link">
          <dt>{t.package}</dt>
          <dd className="pc-mono">
            {m.id} · v{m.version}
          </dd>
        </div>
        <div className="pc-foot__hash">
          <dt>{t.hash}</dt>
          <dd className="pc-mono">{pkg.hash}</dd>
        </div>
        <div className="pc-foot__link">
          <dt>{t.open}</dt>
          <dd className="pc-mono">
            <a href={link}>{link}</a>
          </dd>
        </div>
      </dl>
      <QrCode text={link} label={`${t.open}: ${link}`} />
    </footer>
  );
}
