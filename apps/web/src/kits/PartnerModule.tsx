// Partner view: paste a module descriptor, see conformance and which experiments it would enable.
import { useState } from 'react';
import { ModuleDescriptor } from '@together/protocol';
import { useInventory, useRegistry } from '../library/data/inventory';
import { marginalUnlocks, type CatalogRequirement } from '../library/data/readiness';
import { loadModule, optionalFn } from '../library/data/optional';

void loadModule('units');

interface Check { ok: boolean; warn?: boolean; text: string }

export function conformance(json: unknown, known: string[]): { checks: Check[]; descriptor?: ModuleDescriptor } {
  const parsed = ModuleDescriptor.safeParse(json);
  if (!parsed.success) {
    return { checks: parsed.error.issues.slice(0, 6).map((i) => ({ ok: false, text: `${i.path.join('.') || 'descriptor'}: ${i.message}` })) };
  }
  const d = parsed.data;
  const parseUnit = optionalFn<(u: string) => unknown>('units', 'parseUnit');
  const ids = d.channels.map((c) => c.id);
  const checks: Check[] = [
    { ok: true, text: 'Matches the module descriptor schema' },
    { ok: d.channels.length > 0, text: `${d.channels.length} channel${d.channels.length === 1 ? '' : 's'} declared` },
    { ok: new Set(ids).size === ids.length, text: 'Channel ids are unique' },
    { ok: Object.keys(d.eventKeys).every((k) => ids.includes(k)), text: 'Every event key feeds a declared channel' },
    { ok: Boolean(d.docsUrl), warn: true, text: d.docsUrl ? 'Documentation linked' : 'No documentation link' },
    {
      ok: d.channels.every((c) => c.evidence !== 'unknown'),
      warn: true,
      text: d.channels.every((c) => c.evidence !== 'unknown') ? 'Every channel states its evidence' : 'Some channels have unknown evidence',
    },
  ];
  if (parseUnit) {
    const bad = d.channels.filter((c) => {
      try {
        parseUnit(c.quantity.unit);
        return false;
      } catch {
        return true;
      }
    });
    checks.push({ ok: !bad.length, text: bad.length ? `Unknown units: ${bad.map((c) => c.quantity.unit).join(', ')}` : 'All units parse' });
  }
  if (known.includes(d.id)) checks.push({ ok: true, warn: true, text: `Replaces the existing ${d.id} entry on this device` });
  return { checks, descriptor: checks.some((c) => !c.ok && !c.warn) ? undefined : d };
}

export function PartnerModule({ reqs, owned }: { reqs: CatalogRequirement[]; owned: ModuleDescriptor[] }) {
  const registry = useRegistry();
  const partner = useInventory((s) => s.partnerModules);
  const add = useInventory((s) => s.addPartnerModule);
  const remove = useInventory((s) => s.removePartnerModule);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ReturnType<typeof conformance>>();

  function check() {
    try {
      setResult(conformance(JSON.parse(text), registry.map((r) => r.descriptor.id)));
    } catch (e) {
      setResult({ checks: [{ ok: false, text: `Not valid JSON: ${(e as Error).message}` }] });
    }
  }

  const enables = result?.descriptor ? marginalUnlocks(owned, [result.descriptor], reqs).get(result.descriptor.id) ?? [] : [];

  return (
    <div className="card stack">
      <h2>Add a module</h2>
      <p className="small muted" style={{ margin: 0 }}>Stays on this device.</p>
      <textarea rows={6} className="mono" value={text} onChange={(e) => setText(e.target.value)} placeholder='{"id": "...", "name": "...", "channels": [...], "status": "documented-untested"}' />
      <div className="row">
        <button onClick={check} disabled={!text.trim()}>Check conformance</button>
        {result?.descriptor && <button className="btn-primary" onClick={() => add(result.descriptor!)}>Add to registry</button>}
      </div>
      {result && (
        <ul className="why" style={{ listStyle: 'none', paddingLeft: 0 }}>
          {result.checks.map((c, i) => (
            <li key={i} className={c.ok ? '' : c.warn ? '' : 'reject'}>
              {c.ok ? (c.warn ? '! ' : '✓ ') : c.warn ? '! ' : '✗ '}
              {c.text}
            </li>
          ))}
        </ul>
      )}
      {result?.descriptor && (
        <p className="small" style={{ margin: 0 }}>
          Enables {enables.length ? enables.map((id) => reqs.find((r) => r.id === id)?.title ?? id).join(', ') : 'no further experiments'} with your current kit.
        </p>
      )}
      {partner.length > 0 && (
        <div className="row small">
          Added here:
          {partner.map((p) => (
            <span key={p.id} className="chip">
              {p.name} <button aria-label={`Remove ${p.name}`} style={{ padding: '0 4px', border: 0 }} onClick={() => remove(p.id)}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
