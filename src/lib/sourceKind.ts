export type SourceKind = 'Primary' | 'Official' | 'Secondary' | 'News';

const PRIMARY_HOSTS = [
  'pubmed.ncbi.nlm.nih.gov',
  'ncbi.nlm.nih.gov',
  'arxiv.org',
  'api.crossref.org',
  'crossref.org',
  'openalex.org',
  'api.openalex.org',
  'sec.gov',
  'data.sec.gov',
  'eutils.ncbi.nlm.nih.gov',
];

const NEWS_HOSTS = [
  'reuters.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'nytimes.com',
  'theguardian.com', 'hindustantimes.com', 'timesofindia.indiatimes.com',
  'indianexpress.com', 'thehindu.com', 'ndtv.com', 'aljazeera.com',
  'bloomberg.com', 'wsj.com', 'ft.com', 'economictimes.indiatimes.com',
];

function cleanDomain(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

export function isOfficialDomainName(domain: string): boolean {
  const d = cleanDomain(domain);
  return (
    /(^|\.)(gov|edu|mil|int)(\.[a-z]{2})?$/.test(d) ||
    /\.gov\.[a-z]{2}$/.test(d) ||
    /\.ac\.[a-z]{2}$/.test(d) ||
    d.endsWith('.europa.eu') ||
    d.endsWith('.who.int') ||
    d.endsWith('.un.org')
  );
}

/** Type label only. It never claims the source itself is true. */
export function classifySource(domain: string, url = ''): SourceKind {
  const d = cleanDomain(domain);
  let path = '';
  try { path = new URL(url).pathname.toLowerCase(); } catch { /* domain is enough */ }
  if (PRIMARY_HOSTS.some((h) => d === h || d.endsWith(`.${h}`))) return 'Primary';
  if (d.endsWith('.gov') || d.includes('.gov.') || d === 'sec.gov') return 'Primary';
  if (/(^|\.)(doi\.org)$/.test(d) || path.includes('/doi/')) return 'Primary';
  if (isOfficialDomainName(d)) return 'Official';
  if (NEWS_HOSTS.some((h) => d === h || d.endsWith(`.${h}`))) return 'News';
  return 'Secondary';
}

export type PrimaryRoute = 'academic' | 'medical' | 'finance' | 'official' | null;

export function detectPrimaryRoute(query: string): PrimaryRoute {
  const q = ` ${query.toLowerCase()} `;
  if (/\b(sec filing|10-k|10-q|annual report|earnings|revenue|net income|balance sheet|stock|shares|gaap|company filing)\b/.test(q)) return 'finance';
  if (/\b(vaccine|clinical trial|patient|patients|disease|drug|treatment|hospitalisation|hospitalization|mortality|diagnosis|therapy|pubmed|medical)\b/.test(q)) return 'medical';
  if (/\b(study|studies|paper|research|journal|doi|arxiv|meta-analysis|experiment|scientists?|peer[- ]reviewed)\b/.test(q)) return 'academic';
  if (/\b(government|ministry|official|law|act|regulation|policy|court|university|exam|scholarship|scheme|notification)\b/.test(q)) return 'official';
  return null;
}

export function primaryDomainsForRoute(route: PrimaryRoute): string[] {
  switch (route) {
    case 'medical': return ['pubmed.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov', 'who.int', 'nih.gov', 'cdc.gov'];
    case 'academic': return ['arxiv.org', 'crossref.org', 'openalex.org', 'nature.com', 'science.org'];
    case 'finance': return ['sec.gov', 'data.sec.gov'];
    case 'official': return ['*.gov', '*.edu', '*.gov.in', '*.ac.in', '*.gov.uk', '*.europa.eu'];
    default: return [];
  }
}

export function sourceKindRank(kind: SourceKind | undefined): number {
  return kind === 'Primary' ? 4 : kind === 'Official' ? 3 : kind === 'News' ? 2 : 1;
}
