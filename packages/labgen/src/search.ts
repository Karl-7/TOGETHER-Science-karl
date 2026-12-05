/**
 * Optional grounding search (Tavily). Strictly time-boxed: any failure or timeout returns no results, so the
 * lab is drafted without them rather than late.
 */
import type { SearchSnippet } from './prompt';

export const SEARCH_URL = 'https://api.tavily.com/search';
/** Default time box. Short on purpose: the lab starts appearing only after the search, so a slow search is skipped. */
export const SEARCH_TIMEOUT_MS = 1000;

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  json(): Promise<unknown>;
}>;

const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u) && u.length <= 500;

export async function searchSources(query: string, key: string, fetchFn: FetchFn, timeoutMs = SEARCH_TIMEOUT_MS): Promise<SearchSnippet[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.slice(0, 400), search_depth: 'basic', max_results: 5 }),
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: unknown };
    if (!Array.isArray(data.results)) return [];
    const out: SearchSnippet[] = [];
    for (const r of data.results.slice(0, 5)) {
      if (!r || typeof r !== 'object') continue;
      const { title, url, content } = r as Record<string, unknown>;
      if (!isHttp(url)) continue;
      out.push({
        title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : url,
        url,
        content: typeof content === 'string' ? content.replace(/\s+/g, ' ').trim().slice(0, 600) : '',
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
