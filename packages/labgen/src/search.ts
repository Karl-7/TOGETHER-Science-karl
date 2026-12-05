/**
 * Optional grounding search (Tavily). Strictly time-boxed: any failure or timeout returns no results, so the
 * lab is drafted without them rather than late.
 *
 * Sources are shown to people next to the lab, so they have to be references a teacher would accept. The search
 * runs over a list of reference and education sites only; results are filtered again here (excluded sites and
 * untitled or duplicate pages go) and ranked: reference sites first, then university and government sites,
 * each in the search's order of relevance. At most MAX_SOURCES are kept.
 */
import type { SearchSnippet } from './prompt';

export const SEARCH_URL = 'https://api.tavily.com/search';
export const SEARCH_TIMEOUT_MS = 1500;
export const MAX_SOURCES = 3;
/** Results asked for, so that filtering still leaves a few good ones. */
const SEARCH_RESULTS = 8;

/** Reference and education sites the search runs over. Subdomains count (en.wikipedia.org matches wikipedia.org). */
export const PREFERRED_DOMAINS = [
  'wikipedia.org',
  'britannica.com',
  'hyperphysics.phy-astr.gsu.edu',
  'physicsclassroom.com',
  'openstax.org',
  'khanacademy.org',
  'phet.colorado.edu',
  'libretexts.org',
  'physics.info',
  'ck12.org',
  'nasa.gov',
  'noaa.gov',
  'usgs.gov',
  'nist.gov',
  'energy.gov',
  'epa.gov',
  'metoffice.gov.uk',
  'si.edu',
  'exploratorium.edu',
  'iop.org',
  'rsc.org',
  'acs.org',
  'nature.com',
  'physicsworld.com',
  'scientificamerican.com',
  'nationalgeographic.com',
  'bbc.co.uk',
  'sciencelearn.org.nz',
] as const;

/** Never cited: social media, Q&A sites, homework and content farms. */
export const EXCLUDED_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'threads.net',
  'pinterest.com',
  'tumblr.com',
  'reddit.com',
  'linkedin.com',
  'youtube.com',
  'medium.com',
  'quora.com',
  'answers.com',
  'reference.com',
  'ask.com',
  'yahoo.com',
  'stackexchange.com',
  'physicsforums.com',
  'socratic.org',
  'brainly.com',
  'brainly.in',
  'chegg.com',
  'coursehero.com',
  'studocu.com',
  'scribd.com',
  'quizlet.com',
  'slideshare.net',
  'wikihow.com',
  'ehow.com',
  'sciencing.com',
  'bartleby.com',
  'gauthmath.com',
  'numerade.com',
  'cliffsnotes.com',
  'sparknotes.com',
  'byjus.com',
  'vedantu.com',
  'toppr.com',
  'doubtnut.com',
] as const;

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  json(): Promise<unknown>;
}>;

const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u) && u.length <= 500;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

const matches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * How much to trust a source: 0 for a preferred reference site, 1 for a university or government site, 2 for
 * anything else, undefined for an excluded site.
 */
export function sourceTier(url: string): 0 | 1 | 2 | undefined {
  const host = hostOf(url);
  if (!host || EXCLUDED_DOMAINS.some((d) => matches(host, d))) return undefined;
  if (PREFERRED_DOMAINS.some((d) => matches(host, d))) return 0;
  if (/\.(edu|gov)$/.test(host) || /\.(ac|edu|gov)\.[a-z]{2}$/.test(host)) return 1;
  return 2;
}

/** A real title: present, not the URL, not a file name, not "Untitled". */
function cleanTitle(title: unknown, url: string): string | undefined {
  if (typeof title !== 'string') return undefined;
  const t = title
    .replace(/\s+/g, ' ')
    .replace(/^[\s|:–-]+|[\s|:–-]+$/g, '')
    .trim();
  if (t.length < 4 || t === url || /^https?:\/\//i.test(t) || /^untitled\b/i.test(t) || /\.(pdf|docx?|pptx?|txt|html?)$/i.test(t)) return undefined;
  return t.slice(0, 160);
}

/**
 * Keep the results worth citing, best first: excluded and untitled results go, reference and education sites
 * lead, and other sites are used only when nothing better came back.
 */
export function pickSources(results: unknown[]): SearchSnippet[] {
  const seen = new Set<string>();
  const titles = new Set<string>();
  const ranked: { tier: 0 | 1 | 2; order: number; snippet: SearchSnippet }[] = [];
  results.forEach((r, order) => {
    if (!r || typeof r !== 'object') return;
    const { title, url, content } = r as Record<string, unknown>;
    if (!isHttp(url) || seen.has(url)) return;
    const tier = sourceTier(url);
    const name = cleanTitle(title, url);
    if (tier === undefined || !name || titles.has(name.toLowerCase())) return;
    seen.add(url);
    titles.add(name.toLowerCase());
    ranked.push({ tier, order, snippet: { title: name, url, content: typeof content === 'string' ? content.replace(/\s+/g, ' ').trim().slice(0, 600) : '' } });
  });
  ranked.sort((a, b) => a.tier - b.tier || a.order - b.order);
  const good = ranked.filter((r) => r.tier < 2);
  return (good.length ? good : ranked.slice(0, 2)).slice(0, MAX_SOURCES).map((r) => r.snippet);
}

export async function searchSources(query: string, key: string, fetchFn: FetchFn, timeoutMs = SEARCH_TIMEOUT_MS): Promise<SearchSnippet[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.slice(0, 400), search_depth: 'basic', max_results: SEARCH_RESULTS, include_domains: [...PREFERRED_DOMAINS] }),
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: unknown };
    if (!Array.isArray(data.results)) return [];
    return pickSources(data.results.slice(0, 20));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
