// Evidence: every claim with its status, the evidence behind it, the method and its limitations.
// Reads evidence/claims.json when the repo has one, else the starter list next to this file.
// Evidence files that ship with the app are linked; other references keep their repo path.
import { Disclosure, Tag, type TagTone } from '../design';
import { useT, type TFunction } from '../i18n';
import seed from './claims.seed.json';
import { evidenceMessages } from './messages';
import { evidenceRefs, isStatus, repoPath, statusCounts, type ClaimsFile, type EvidenceRef } from './model';
import './evidence.css';

const repoClaims = import.meta.glob('../../../../evidence/claims.json', { eager: true, import: 'default' });
const served = import.meta.glob(['../../../../evidence/**/*', '!../../../../evidence/claims.json', '../../../../fixtures/recorded/*'], {
  eager: true,
  query: '?url',
  import: 'default',
});
const FILES: Record<string, string> = Object.fromEntries(Object.entries(served).map(([k, url]) => [repoPath(k), url as string]));

const TONE: Record<string, TagTone> = {
  'live-tested': 'ok',
  'recorded-real': 'ok',
  'software-tested': 'neutral',
  simulated: 'neutral',
  proposed: 'warn',
  blocked: 'danger',
};

function load(): ClaimsFile {
  const repo = Object.values(repoClaims)[0] as ClaimsFile | undefined;
  return repo && Array.isArray(repo.claims) ? repo : (seed as ClaimsFile);
}

function Refs({ refs, t }: { refs: EvidenceRef[]; t: TFunction<typeof evidenceMessages> }) {
  return refs.length ? (
      <ul className="evp-refs">
        {refs.map((r) => (
          <li key={r.path}>
            {r.url ? (
              <a href={r.url} target="_blank" rel="noreferrer">
                {r.path}
                <span className="sr-only"> ({t('opens')})</span>
              </a>
            ) : (
              <span>{r.path}</span>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <span className="evp-muted">{t('notRecorded')}</span>
    );
}

export default function EvidencePage() {
  const t = useT(evidenceMessages);
  const data = load();
  const status = (s: string) => (isStatus(s) ? t(`status.${s}`) : s);
  const st = data.station;
  const fileList = Object.keys(FILES)
    .filter((p) => p.startsWith('evidence/'))
    .sort();

  return (
    <main className="evp">
      <header className="evp-head">
        <h1>{t('title')}</h1>
        <p className="evp-counts tnum">
          {statusCounts(data.claims)
            .map(([s, n]) => `${n} ${status(s).toLowerCase()}`)
            .join(' · ')}
          {data.updated && <span> · {t('updated', { date: data.updated })}</span>}
        </p>
        {data.rule && (
          <Disclosure summary={t('rule')} className="evp-rule">
            <p>{data.rule}</p>
          </Disclosure>
        )}
      </header>

      <section aria-labelledby="evp-claims">
        <h2 id="evp-claims" className="sr-only">
          {t('claims')}
        </h2>
        <table className="evp-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">{t('col.claim')}</th>
              <th scope="col" role="columnheader">{t('col.status')}</th>
              <th scope="col" role="columnheader">{t('col.evidence')}</th>
              <th scope="col" role="columnheader">{t('col.method')}</th>
              <th scope="col" role="columnheader">{t('col.limitations')}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.claims.map((c, i) => (
              <tr key={c.id ?? i} role="row">
                <th scope="row" role="rowheader" className="evp-claim">
                  {c.claim}
                </th>
                <td role="cell" data-label={t('col.status')} className="evp-status">
                  <Tag tone={TONE[c.status] ?? 'neutral'}>{status(c.status)}</Tag>
                </td>
                <td role="cell" data-label={t('col.evidence')} className="evp-mono">
                  <Refs t={t} refs={evidenceRefs(c.evidence, FILES)} />
                </td>
                <td role="cell" data-label={t('col.method')}>{c.method || <span className="evp-muted">{t('notRecorded')}</span>}</td>
                <td role="cell" data-label={t('col.limitations')} className="evp-limits">
                  {c.limitations || <span className="evp-muted">{t('none')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {st && (
        <section className="evp-section" aria-labelledby="evp-station">
          <h2 id="evp-station">{t('station')}</h2>
          <dl className="evp-dl">
            {st.board && (
              <div>
                <dt>{t('st.board')}</dt>
                <dd>{st.board}</dd>
              </div>
            )}
            {st.connection && (
              <div>
                <dt>{t('st.connection')}</dt>
                <dd>{st.connection}</dd>
              </div>
            )}
            {st.modules?.map((m) => (
              <div key={m.module}>
                <dt>{t('st.port', { n: m.port })}</dt>
                <dd>
                  {m.name} <span className="evp-mono evp-muted">{m.module}</span>
                </dd>
              </div>
            ))}
            {st.firmware && (
              <div>
                <dt>{t('st.firmware')}</dt>
                <dd>{st.firmware}</dd>
              </div>
            )}
            {st.firmwareEmits && (
              <div>
                <dt>{t('st.emits')}</dt>
                <dd>{st.firmwareEmits}</dd>
              </div>
            )}
            {st.observedRate && (
              <div>
                <dt>{t('st.rate')}</dt>
                <dd>{st.observedRate}</dd>
              </div>
            )}
            {st.outOfRange && (
              <div>
                <dt>{t('st.range')}</dt>
                <dd>{st.outOfRange}</dd>
              </div>
            )}
            {st.evidence && (
              <div>
                <dt>{t('col.evidence')}</dt>
                <dd className="evp-mono">
                  <Refs t={t} refs={evidenceRefs(st.evidence, FILES)} />
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {fileList.length > 0 && (
        <section className="evp-section" aria-labelledby="evp-files">
          <h2 id="evp-files">{t('files')}</h2>
          <Refs t={t} refs={fileList.map((p) => ({ path: p, url: FILES[p] }))} />
        </section>
      )}
    </main>
  );
}

