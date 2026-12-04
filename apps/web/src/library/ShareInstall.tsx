// Share links: /library?install=<url of a .tgpkg>. The package is fetched, checked with
// unpackExperiment and installed only after the teacher confirms. Rejections list every reason.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ExperimentManifest } from '@together/protocol';
import { entryFromManifest, installPackage } from './data/catalog';
import { verifyPackage } from './data/packages';
import { useCurrentWorkspace } from './data/workspaces';
import { ValidationBadge } from './ui';

type State =
  | { kind: 'loading' }
  | { kind: 'rejected'; reasons: string[] }
  | { kind: 'ready'; manifest: ExperimentManifest; bytes: Uint8Array; packageHash: string; warnings: string[] }
  | { kind: 'installed'; title: string };

export function shareLink(packageUrl: string): string {
  const abs = new URL(packageUrl, window.location.origin).href;
  return `${window.location.origin}/library?install=${encodeURIComponent(abs)}`;
}

function checkUrl(raw: string): URL | string {
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return 'The link does not contain a valid address.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return `Only http and https addresses can be installed from (got ${url.protocol}).`;
  return url;
}

export function ShareInstall({ installedKeys, onInstalled }: { installedKeys: Set<string>; onInstalled: (key: string) => void }) {
  const [params, setParams] = useSearchParams();
  const raw = params.get('install');
  const ws = useCurrentWorkspace();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    if (!raw) return;
    let live = true;
    setState({ kind: 'loading' });
    (async () => {
      const url = checkUrl(raw);
      if (typeof url === 'string') return setState({ kind: 'rejected', reasons: [url] });
      let bytes: Uint8Array;
      try {
        const res = await fetch(url.href, { cache: 'no-store' });
        if (!res.ok) return live && setState({ kind: 'rejected', reasons: [`The server answered ${res.status} ${res.statusText}.`] });
        bytes = new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        return live && setState({ kind: 'rejected', reasons: [`The package could not be downloaded (${(err as Error).message}). The server may not allow access from this page.`] });
      }
      const v = await verifyPackage(bytes);
      if (!live) return;
      setState(v.ok ? { kind: 'ready', manifest: v.manifest, bytes: v.bytes, packageHash: v.packageHash, warnings: v.warnings } : { kind: 'rejected', reasons: v.reasons });
    })();
    return () => {
      live = false;
    };
  }, [raw]);

  if (!raw) return null;
  const close = () => {
    params.delete('install');
    setParams(params, { replace: true });
  };

  async function install() {
    if (state.kind !== 'ready') return;
    const m = state.manifest;
    const key = `${m.id}@${m.version}`;
    const fileName = decodeURIComponent(new URL(raw!, window.location.origin).pathname.split('/').pop() || `${key}.tgpkg`);
    await installPackage({ key, manifest: m, bytes: state.bytes, packageHash: state.packageHash, installedAt: new Date().toISOString(), fileName, source: 'link', sourceUrl: raw! });
    setState({ kind: 'installed', title: m.version });
    onInstalled(`installed:${key}`);
  }

  return (
    <section className="card stack share-install" aria-label="Install from link">
      <div>
        <h2>Install from a link</h2>
        <p className="small muted mono break">{raw}</p>
      </div>
      {state.kind === 'loading' && <p className="small" role="status">Checking…</p>}
      {state.kind === 'rejected' && (
        <div className="small reject" role="alert">
          Not installed:
          <ul className="why">{state.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
      {state.kind === 'ready' && (
        <>
          <div>
            <strong>{state.manifest.title}</strong> <span className="muted">{state.manifest.version}</span>
            <p className="small muted" style={{ margin: '2px 0 0' }}>
              {state.manifest.provenance.authors.join(', ')} · {state.manifest.provenance.license}
            </p>
          </div>
          <div className="row">
            <ValidationBadge entry={entryFromManifest(state.manifest)} manifest={state.manifest} />
            <span className="small muted">Checks passed · no code</span>
          </div>
          {state.warnings.length > 0 && <ul className="why">{state.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
          {installedKeys.has(`${state.manifest.id}@${state.manifest.version}`) ? (
            <p className="small">Already installed.</p>
          ) : (
            <div className="row">
              <button className="btn-primary" type="button" onClick={() => void install()}>Install in {ws.name}</button>
            </div>
          )}
        </>
      )}
      {state.kind === 'installed' && <p className="small" role="status">Installed, pinned to {state.title}.</p>}
      <div className="row">
        <button type="button" onClick={close}>{state.kind === 'installed' ? 'Done' : 'Cancel'}</button>
      </div>
    </section>
  );
}
