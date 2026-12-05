// Search and filters, placed at the results. On phones the filters live in one sheet; on wider screens
// the most used ones sit inline and the rest open in the same sheet. Active filters are always visible
// and removable one by one.
import { useId, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { Readiness } from '@together/protocol';
import { Button, Segmented, Sheet } from '../design';
import { READINESS_LABEL, type StationKind } from './data/readiness';
import { MODE_LABEL, topicLabel } from './status';

export type FitFilter = '' | 'fits' | Readiness;

export interface FilterState {
  q: string;
  family: string;
  maxMin: number;
  fit: FitFilter;
  moduleId: string;
  mode: string;
  validation: string;
}

export const NO_FILTERS: FilterState = { q: '', family: '', maxMin: 0, fit: '', moduleId: '', mode: '', validation: '' };

export const VALIDATION_LABEL: Record<string, string> = {
  draft: 'Draft',
  'schema-valid': 'Well formed',
  compiled: 'Checked',
  'rehearsal-tested': 'Rehearsal-tested',
  'hardware-tested': 'Hardware-tested',
  'teacher-reviewed': 'Teacher-reviewed',
  withdrawn: 'Withdrawn',
};

const DURATIONS = [15, 30, 45, 60] as const;

interface Options {
  families: string[];
  modes: string[];
  modules: { id: string; name: string }[];
  validations: readonly string[];
}

interface Props extends Options {
  value: FilterState;
  onChange: (next: FilterState) => void;
  count: number;
  total: number;
  station: StationKind;
  onStation: (s: StationKind) => void;
  connectedName?: string;
  compact: boolean;
}

function fitLabel(f: FitFilter, station: StationKind): string {
  if (f === 'fits') return station === 'connected' ? 'Fits this instrument' : 'Fits my kit';
  return f ? READINESS_LABEL[f] : 'Any';
}

/** Labels for each active filter except the search text, with a function that clears it. */
function activeChips(v: FilterState, o: Options, station: StationKind): { key: keyof FilterState; label: string }[] {
  const out: { key: keyof FilterState; label: string }[] = [];
  if (v.family) out.push({ key: 'family', label: topicLabel(v.family) });
  if (v.maxMin) out.push({ key: 'maxMin', label: `Up to ${v.maxMin} min` });
  if (v.fit) out.push({ key: 'fit', label: fitLabel(v.fit, station) });
  if (v.moduleId) out.push({ key: 'moduleId', label: `Uses ${o.modules.find((m) => m.id === v.moduleId)?.name ?? v.moduleId}` });
  if (v.mode) out.push({ key: 'mode', label: MODE_LABEL[v.mode] ?? v.mode });
  if (v.validation) out.push({ key: 'validation', label: VALIDATION_LABEL[v.validation] ?? v.validation });
  return out;
}

export function Filters(p: Props) {
  const { value: v, onChange, compact } = p;
  const [open, setOpen] = useState(false);
  const searchId = useId();
  const set = <K extends keyof FilterState>(k: K, x: FilterState[K]) => onChange({ ...v, [k]: x });
  const chips = activeChips(v, p, p.station);
  const filtered = chips.length > 0 || v.q.trim() !== '';

  return (
    <div className="lib-filters">
      <div className="lib-filterbar">
        <div className="lib-search">
          <label htmlFor={searchId} className="sr-only">Search experiments</label>
          <Search size={18} aria-hidden="true" className="lib-search__icon" />
          <input
            id={searchId}
            type="search"
            value={v.q}
            onChange={(e) => set('q', e.target.value)}
            placeholder="Search experiments"
            autoComplete="off"
            enterKeyHint="search"
          />
        </div>
        {!compact && (
          <>
            <label className="lib-inline">
              <span className="sr-only">Topic</span>
              <select value={v.family} onChange={(e) => set('family', e.target.value)}>
                <option value="">All topics</option>
                {p.families.map((f) => <option key={f} value={f}>{topicLabel(f)}</option>)}
              </select>
            </label>
            {p.station !== 'rehearsal' && (
              <label className="lib-toggle">
                <input type="checkbox" checked={v.fit === 'fits'} onChange={(e) => set('fit', e.target.checked ? 'fits' : '')} />
                {fitLabel('fits', p.station)}
              </label>
            )}
          </>
        )}
        <Button className="lib-filterbtn" icon={<SlidersHorizontal size={16} />} onClick={() => setOpen(true)} aria-haspopup="dialog">
          {compact ? 'Filters' : 'More filters'}
          {compact && chips.length > 0 && <span className="lib-count" aria-label={`${chips.length} active`}>{chips.length}</span>}
        </Button>
      </div>

      <div className="lib-resultline">
        <p className="lib-total" role="status" aria-live="polite">
          {filtered ? `${p.count} of ${p.total} experiments` : `${p.total} experiments`}
        </p>
        {chips.length > 0 && (
          <ul className="lib-chips" aria-label="Active filters">
            {chips.map((c) => (
              <li key={c.key}>
                <button type="button" className="lib-chip" onClick={() => set(c.key, NO_FILTERS[c.key])} aria-label={`Remove filter: ${c.label}`}>
                  {c.label} <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="lib-clear" onClick={() => onChange({ ...NO_FILTERS, q: v.q })}>Clear filters</button>
            </li>
          </ul>
        )}
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Filters"
        size="sm"
        className="lib-sheet"
        footer={
          <>
            <Button variant="quiet" onClick={() => onChange({ ...NO_FILTERS, q: v.q })} disabled={!chips.length}>Clear</Button>
            <Button variant="primary" onClick={() => setOpen(false)}>Show {p.count} {p.count === 1 ? 'experiment' : 'experiments'}</Button>
          </>
        }
      >
        <div className="lib-sheet__body">
          <label className="lib-field">
            Topic
            <select value={v.family} onChange={(e) => set('family', e.target.value)}>
              <option value="">All topics</option>
              {p.families.map((f) => <option key={f} value={f}>{topicLabel(f)}</option>)}
            </select>
          </label>
          <div className="lib-field">
            <span>Length, at most (minutes)</span>
            <Segmented
              label="Length, at most (minutes)"
              value={String(v.maxMin)}
              onChange={(x) => set('maxMin', Number(x))}
              options={[{ value: '0', label: 'Any' }, ...DURATIONS.map((d) => ({ value: String(d), label: String(d) }))]}
            />
          </div>
          <div className="lib-field">
            <span>Check against</span>
            <Segmented<StationKind>
              label="Check against"
              value={p.station}
              onChange={p.onStation}
              options={[
                { value: 'kit', label: 'My kit' },
                ...(p.connectedName ? [{ value: 'connected' as const, label: 'Instrument' }] : []),
                { value: 'rehearsal', label: 'Rehearsal' },
              ]}
            />
          </div>
          {p.station !== 'rehearsal' && (
            <label className="lib-field">
              Readiness
              <select value={v.fit} onChange={(e) => set('fit', e.target.value as FitFilter)}>
                <option value="">Any</option>
                <option value="fits">{fitLabel('fits', p.station)}</option>
                {(Object.keys(READINESS_LABEL) as Readiness[]).filter((r) => r !== 'rehearsal-only').map((r) => <option key={r} value={r}>{READINESS_LABEL[r]}</option>)}
              </select>
            </label>
          )}
          <label className="lib-field">
            Module
            <select value={v.moduleId} onChange={(e) => set('moduleId', e.target.value)}>
              <option value="">Any module</option>
              {p.modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="lib-field">
            Activity type
            <select value={v.mode} onChange={(e) => set('mode', e.target.value)}>
              <option value="">Any</option>
              {p.modes.map((m) => <option key={m} value={m}>{MODE_LABEL[m] ?? m}</option>)}
            </select>
          </label>
          <label className="lib-field">
            Validation
            <select value={v.validation} onChange={(e) => set('validation', e.target.value)}>
              <option value="">Any</option>
              {p.validations.map((x) => <option key={x} value={x}>{VALIDATION_LABEL[x] ?? x}</option>)}
            </select>
          </label>
        </div>
      </Sheet>
    </div>
  );
}
