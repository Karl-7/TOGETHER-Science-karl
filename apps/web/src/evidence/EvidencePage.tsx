// Proof table: every claim with its status, evidence, method and limitations.
// Reads evidence/claims.json when the repo has one, else the starter list next to this file.
import seed from './claims.seed.json';
import { Space } from '../library/ui';

type Status = 'live-tested' | 'software-tested' | 'recorded-real' | 'simulated' | 'proposed' | 'blocked';
interface Claim { id: string; claim: string; status: Status; evidence?: string; method: string; limitations: string }
interface StationInfo { board?: string; connection?: string; modules?: { module: string; name: string; port: number }[]; firmware?: string; firmwareEmits?: string; observedRate?: string; outOfRange?: string; evidence?: string }
interface ClaimsFile { updated?: string; station?: StationInfo; claims: Claim[] }

const repoClaims = import.meta.glob('../../../../evidence/claims.json', { eager: true, import: 'default' });
const evidenceFiles = import.meta.glob(['../../../../evidence/**/*', '!../../../../evidence/claims.json'], { eager: true, query: '?url', import: 'default' });

const STATUS_LABEL: Record<Status, string> = {
  'live-tested': 'Live-tested',
  'software-tested': 'Software-tested',
  'recorded-real': 'Recorded (real)',
  simulated: 'Simulated',
  proposed: 'Proposed',
  blocked: 'Blocked',
};
const STATUS_CLASS: Record<Status, string> = {
  'live-tested': 'r-ready',
  'recorded-real': 'r-ready',
  'software-tested': 'r-compatible-alternative',
  simulated: 'r-rehearsal-only',
  proposed: 'r-rehearsal-only',
  blocked: 'r-missing-module',
};

function load(): { data: ClaimsFile; fromRepo: boolean } {
  const repo = Object.values(repoClaims)[0] as ClaimsFile | undefined;
  if (repo && Array.isArray(repo.claims)) return { data: repo, fromRepo: true };
  return { data: seed as ClaimsFile, fromRepo: false };
}

const fileName = (p: string) => p.replace(/^.*evidence\//, 'evidence/');

export default function EvidencePage() {
  const { data } = load();
  const files = Object.entries(evidenceFiles).map(([path, url]) => ({ name: fileName(path), url: url as string }));
  const counts = data.claims.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), {});
  const st = data.station;

  return (
    <Space title="Evidence" wide>
      <p className="small muted" style={{ marginTop: -8 }}>
        {Object.entries(counts).map(([s, n]) => `${n} ${STATUS_LABEL[s as Status].toLowerCase()}`).join(' · ')}
      </p>
      <div className="stack">
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Claim</th><th>Status</th><th>Evidence</th><th>Method</th><th>Limitations</th></tr></thead>
            <tbody>
              {data.claims.map((c) => (
                <tr key={c.id}>
                  <td>{c.claim}</td>
                  <td><span className={`pill ${STATUS_CLASS[c.status] ?? ''}`}>{STATUS_LABEL[c.status] ?? c.status}</span></td>
                  <td className="mono small">{c.evidence ?? <span className="muted">—</span>}</td>
                  <td className="small">{c.method}</td>
                  <td className="small muted">{c.limitations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {st && (
          <div className="card stack">
            <h2>Station and firmware</h2>
            <table>
              <tbody>
                {st.board && <tr><th>Board</th><td>{st.board}</td></tr>}
                {st.connection && <tr><th>Connection</th><td>{st.connection}</td></tr>}
                {st.modules?.map((m) => <tr key={m.module}><th>Port {m.port}</th><td>{m.name} <span className="mono muted">{m.module}</span></td></tr>)}
                {st.firmware && <tr><th>Firmware</th><td>{st.firmware}</td></tr>}
                {st.firmwareEmits && <tr><th>Emits</th><td>{st.firmwareEmits}</td></tr>}
                {st.observedRate && <tr><th>Observed rate</th><td>{st.observedRate}</td></tr>}
                {st.outOfRange && <tr><th>Out of range</th><td>{st.outOfRange}</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {files.length > 0 && (
          <div className="card stack">
            <h2>Hardware evidence files</h2>
            <ul className="lineage">
              {files.map((f) => <li key={f.name}><a className="mono" href={f.url} target="_blank" rel="noreferrer">{f.name.replace(/^.*\//, '').replace(/^\d{4}-\d{2}-\d{2}-/, '')}</a></li>)}
            </ul>
          </div>
        )}
      </div>
    </Space>
  );
}
