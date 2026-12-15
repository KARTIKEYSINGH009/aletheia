import { extractDoi, type PrecisionSource, type SupersedingEvent } from './precision.ts';

/**
 * Crossref and OpenAlex provenance lookup.
 * A retraction flag is a deterministic veto input, never a model opinion.
 * Network failure returns no event; it never invents one.
 */

function eventDate(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (value && typeof value === 'object') {
    const parts = (value as { 'date-parts'?: unknown })['date-parts'];
    if (Array.isArray(parts) && Array.isArray(parts[0])) {
      const [year, month = 1, day = 1] = parts[0] as number[];
      if (year) return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    const dateTime = (value as { 'date-time'?: unknown })['date-time'];
    if (typeof dateTime === 'string') return eventDate(dateTime);
  }
  return '1970-01-01';
}

function eventType(raw: string): SupersedingEvent['event_type'] | null {
  const value = raw.toLowerCase();
  if (value.includes('retract') || value.includes('withdraw')) return 'RETRACTED';
  if (value.includes('concern')) return 'EXPRESSION_OF_CONCERN';
  if (value.includes('restat')) return 'RESTATED';
  if (value.includes('vacat') || value.includes('overturn')) return 'VACATED';
  if (value.includes('amend') || value.includes('correct') || value.includes('erratum') || value.includes('corrigendum')) return 'AMENDED';
  return null;
}

export function parseCrossrefProvenance(data: unknown, doi: string): SupersedingEvent | null {
  if (!data || typeof data !== 'object') return null;
  const message = (data as { message?: unknown }).message;
  if (!message || typeof message !== 'object') return null;
  const record = message as Record<string, unknown>;
  const updates = [
    ...(Array.isArray(record['updated-by']) ? record['updated-by'] : []),
    ...(Array.isArray(record['update-to']) ? record['update-to'] : []),
  ] as Array<Record<string, unknown>>;
  for (const update of updates) {
    const type = eventType(String(update.type ?? update.label ?? ''));
    if (!type) continue;
    const noticeDoi = typeof update.DOI === 'string' ? update.DOI : doi;
    return {
      event_type: type,
      event_date: eventDate(update.updated ?? update.created),
      notice_url: `https://doi.org/${noticeDoi}`,
      source: 'Crossref',
    };
  }
  const relation = record.relation;
  if (relation && typeof relation === 'object') {
    for (const [key, value] of Object.entries(relation as Record<string, unknown>)) {
      const type = eventType(key);
      if (!type) continue;
      const first = Array.isArray(value) ? value[0] as Record<string, unknown> | undefined : undefined;
      const noticeDoi = typeof first?.id === 'string' ? first.id : doi;
      return {
        event_type: type,
        event_date: '1970-01-01',
        notice_url: noticeDoi.startsWith('http') ? noticeDoi : `https://doi.org/${noticeDoi}`,
        source: 'Crossref',
      };
    }
  }
  return null;
}

export function parseOpenAlexProvenance(data: unknown, doi: string): SupersedingEvent | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.is_retracted !== true) return null;
  return {
    event_type: 'RETRACTED',
    event_date: eventDate(record.publication_date),
    notice_url: typeof record.id === 'string' ? record.id : `https://doi.org/${doi}`,
    source: 'OpenAlex',
  };
}

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Aletheia precision verifier (mailto:verityhelps@gmail.com)',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

export async function lookupDoiProvenance(doi: string): Promise<SupersedingEvent | null> {
  const clean = doi.trim().toLowerCase();
  if (!/^10\.\d{4,9}\//.test(clean)) return null;
  const encoded = encodeURIComponent(clean);
  const [crossref, openalex] = await Promise.all([
    fetchJson(`https://api.crossref.org/works/${encoded}`),
    fetchJson(`https://api.openalex.org/works/https://doi.org/${encoded}`),
  ]);
  return parseCrossrefProvenance(crossref, clean) ?? parseOpenAlexProvenance(openalex, clean);
}

/**
 * Look up every distinct DOI in claims and cited sources, capped so a
 * paste cannot turn into an unbounded registry crawl.
 */
export async function lookupProvenanceForSources(
  claimTexts: string[],
  sources: PrecisionSource[],
  cap = 8
): Promise<Record<string, SupersedingEvent | null>> {
  const dois = new Set<string>();
  for (const text of claimTexts) {
    const doi = extractDoi(text);
    if (doi) dois.add(doi);
  }
  for (const source of sources) {
    const doi = extractDoi(`${source.url} ${source.excerpt ?? ''} ${source.snippet}`);
    if (doi) dois.add(doi);
  }
  const selected = Array.from(dois).slice(0, cap);
  const entries = await Promise.all(selected.map(async (doi) => [doi, await lookupDoiProvenance(doi)] as const));
  const out: Record<string, SupersedingEvent | null> = {};
  for (const [doi, event] of entries) {
    out[doi] = event;
    out[`doi:${doi}`] = event;
  }
  return out;
}
