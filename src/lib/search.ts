import dns from 'node:dns/promises';
import net from 'node:net';
import type { Depth, SearchFilters, VerifiedSource } from './types';

interface CandidateResult {
  url: string;
  title: string;
  snippet: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FETCH_TIMEOUT_MS = 6000;
const MAX_PAGE_BYTES = 240_000;
const MAX_REDIRECTS = 4;
const MAX_VERIFIED_SOURCES = 10;

export interface SearchOptions {
  depth?: Depth;
  filters?: SearchFilters;
  /** Cap on verified sources returned. Depth sets the default. */
  maxSources?: number;
  /** Cap on queries searched. Depth sets the default. */
  maxQueries?: number;
}

const DEPTH_LIMITS: Record<Depth, { maxSources: number; maxQueries: number; candidates: number }> = {
  quick: { maxSources: 4, maxQueries: 1, candidates: 8 },
  checked: { maxSources: 8, maxQueries: 3, candidates: 16 },
  deep: { maxSources: 10, maxQueries: 3, candidates: 20 },
};

/** Official-domain test used for the Official sources only filter. */
export function isOfficialDomain(domain: string): boolean {
  const d = domain.toLowerCase().replace(/^www\./, '');
  return (
    /(^|\.)(gov|edu|mil|int)(\.[a-z]{2})?$/.test(d) ||
    /\.gov\.[a-z]{2}$/.test(d) ||
    /\.ac\.[a-z]{2}$/.test(d) ||
    d.endsWith('.europa.eu') ||
    d.endsWith('.who.int') ||
    d.endsWith('.un.org')
  );
}

const OFFICIAL_TAVILY_DOMAINS = [
  '*.gov', '*.edu', '*.mil', '*.int', '*.gov.in', '*.ac.in', '*.gov.uk', '*.europa.eu',
];

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'ip6-localhost',
  'ip6-loopback',
]);

const BLOCKED_SNIPPET_PATTERNS = [
  /just a moment\.\.\./i,
  /attention required!\s*\|\s*cloudflare/i,
  /enable javascript and cookies to continue/i,
  /please verify you are a human/i,
  /access denied\s*[—|-]?\s*you don't have permission/i,
  /checking if the site connection is secure/i,
  /pardon our interruption/i,
];

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();

  // IPv4-mapped IPv6 address ::ffff:a.b.c.d
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIp(v4);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // unique local
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return null;
  }

  if (net.isIP(host)) {
    return isPrivateOrReservedIp(host) ? null : parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) return null;
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

async function safeFetchPublic(
  rawUrl: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ response: Response; finalUrl: string } | null> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    if (!safeUrl) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(safeUrl.toString(), {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(init.headers || {}),
        },
      });
      clearTimeout(timer);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return null;
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      return { response, finalUrl: safeUrl.toString() };
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  return null;
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '...',
    '&middot;': '·',
    '&copy;': '©',
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&rdquo;': '"',
    '&ldquo;': '"',
  };

  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => named[entity] ?? entity);
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapDuckDuckGoUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;

  let normalized = decoded;
  if (normalized.startsWith('//')) {
    normalized = `https:${normalized}`;
  } else if (normalized.startsWith('/')) {
    normalized = `https://duckduckgo.com${normalized}`;
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.hostname.includes('duckduckgo.com')) {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) {
        return decodeURIComponent(uddg);
      }
      return null;
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parseDuckDuckGoLite(html: string): CandidateResult[] {
  const results: CandidateResult[] = [];
  const linkRegex = /<a\b[^>]*class=["'][^"']*result-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*result-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<td\b[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;

  const links: Array<{ url: string; title: string; pos: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1] ?? match[3] ?? '';
    const rawTitle = match[2] ?? match[4] ?? '';
    const url = unwrapDuckDuckGoUrl(href);
    if (!url) continue;
    if (url.includes('duckduckgo.com/y.js') || url.includes('ad_domain=')) continue;
    links.push({ url, title: stripTags(rawTitle), pos: match.index });
  }

  const snippets: Array<{ text: string; pos: number }> = [];
  while ((match = snippetRegex.exec(html)) !== null) {
    snippets.push({ text: stripTags(match[1]), pos: match.index });
  }

  for (let i = 0; i < links.length; i++) {
    const current = links[i];
    const nextPos = i + 1 < links.length ? links[i + 1].pos : Number.POSITIVE_INFINITY;
    const matchedSnippet = snippets.find((s) => s.pos > current.pos && s.pos < nextPos);
    results.push({
      url: current.url,
      title: current.title || current.url,
      snippet: matchedSnippet?.text ?? '',
    });
  }

  return results;
}

function parseDuckDuckGoHtml(html: string): CandidateResult[] {
  const results: CandidateResult[] = [];
  const linkRegex = /<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*result__a[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<(?:a|div|span)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi;

  const links: Array<{ url: string; title: string; pos: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1] ?? match[3] ?? '';
    const rawTitle = match[2] ?? match[4] ?? '';
    const url = unwrapDuckDuckGoUrl(href);
    if (!url) continue;
    if (url.includes('duckduckgo.com/y.js') || url.includes('ad_domain=')) continue;
    links.push({ url, title: stripTags(rawTitle), pos: match.index });
  }

  const snippets: Array<{ text: string; pos: number }> = [];
  while ((match = snippetRegex.exec(html)) !== null) {
    snippets.push({ text: stripTags(match[1]), pos: match.index });
  }

  for (let i = 0; i < links.length; i++) {
    const current = links[i];
    const nextPos = i + 1 < links.length ? links[i + 1].pos : Number.POSITIVE_INFINITY;
    const matchedSnippet = snippets.find((s) => s.pos > current.pos && s.pos < nextPos);
    results.push({
      url: current.url,
      title: current.title || current.url,
      snippet: matchedSnippet?.text ?? '',
    });
  }

  return results;
}

async function searchDuckDuckGoLite(query: string): Promise<CandidateResult[]> {
  // Primary: POST to DuckDuckGo Lite
  const postRes = await safeFetchPublic(
    'https://lite.duckduckgo.com/lite/',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://lite.duckduckgo.com',
        Referer: 'https://lite.duckduckgo.com/',
      },
      body: new URLSearchParams({ q: query }).toString(),
    },
    7000
  );

  if (postRes && postRes.response.status === 200) {
    const html = await readLimitedText(postRes.response, 350_000);
    const parsed = parseDuckDuckGoLite(html);
    if (parsed.length > 0) return parsed;
  }

  // Secondary Lite attempt via GET
  const getRes = await safeFetchPublic(
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
    { method: 'GET', headers: { Referer: 'https://lite.duckduckgo.com/' } },
    7000
  );

  if (getRes && getRes.response.status === 200) {
    const html = await readLimitedText(getRes.response, 350_000);
    const parsed = parseDuckDuckGoLite(html);
    if (parsed.length > 0) return parsed;
  }

  return [];
}

async function searchDuckDuckGoHtml(query: string): Promise<CandidateResult[]> {
  const res = await safeFetchPublic(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    { method: 'GET', headers: { Referer: 'https://html.duckduckgo.com/' } },
    7000
  );

  if (!res || res.response.status !== 200) return [];
  const html = await readLimitedText(res.response, 350_000);
  return parseDuckDuckGoHtml(html);
}

async function searchOptionalKeyedProviders(
  query: string,
  byoTavilyKey?: string,
  options: SearchOptions = {}
): Promise<CandidateResult[]> {
  // The user's own Tavily key takes precedence over the server env key.
  // Never logged, never stored; used for this request only.
  const tavilyKey = byoTavilyKey?.trim() || process.env.TAVILY_API_KEY?.trim();
  if (tavilyKey) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: tavilyKey,
          query,
          search_depth: options.depth === 'deep' ? 'advanced' : 'basic',
          max_results: options.depth === 'quick' ? 5 : 8,
          ...(options.filters?.officialOnly
            ? { include_domains: OFFICIAL_TAVILY_DOMAINS }
            : {}),
          ...(options.filters?.pastYear ? { time_range: 'year' } : {}),
        }),
        signal: AbortSignal.timeout(7000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{ url?: string; title?: string; content?: string }>;
        };
        const items = (data.results ?? [])
          .filter((r) => typeof r.url === 'string')
          .map((r) => ({
            url: r.url as string,
            title: r.title ?? (r.url as string),
            snippet: r.content ?? '',
          }));
        if (items.length > 0) return items;
      }
    } catch {
      // Fall through to DuckDuckGo Lite
    }
  }

  if (options.filters?.officialOnly || options.filters?.pastYear) {
    // Serper/Brave calls here cannot honour the filters. Fall through to
    // DuckDuckGo, where official domains are filtered in code and the
    // date limit is stated honestly in the UI.
    return [];
  }

  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey) {
    try {
      const res = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': serperKey,
        },
        body: JSON.stringify({ q: query, num: 8 }),
        signal: AbortSignal.timeout(7000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          organic?: Array<{ link?: string; title?: string; snippet?: string }>;
        };
        const items = (data.organic ?? [])
          .filter((r) => typeof r.link === 'string')
          .map((r) => ({
            url: r.link as string,
            title: r.title ?? (r.link as string),
            snippet: r.snippet ?? '',
          }));
        if (items.length > 0) return items;
      }
    } catch {
      // Fall through to DuckDuckGo Lite
    }
  }

  const braveKey = process.env.BRAVE_API_KEY?.trim();
  if (braveKey) {
    try {
      const res = await fetch(
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=8`,
        {
          headers: {
            Accept: 'application/json',
            'X-Subscription-Token': braveKey,
          },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          web?: { results?: Array<{ url?: string; title?: string; description?: string }> };
        };
        const items = (data.web?.results ?? [])
          .filter((r) => typeof r.url === 'string')
          .map((r) => ({
            url: r.url as string,
            title: r.title ?? (r.url as string),
            snippet: r.description ?? '',
          }));
        if (items.length > 0) return items;
      }
    } catch {
      // Fall through to DuckDuckGo Lite
    }
  }

  return [];
}

async function searchSingleQuery(
  query: string,
  byoTavilyKey?: string,
  options: SearchOptions = {}
): Promise<CandidateResult[]> {
  const keyed = await searchOptionalKeyedProviders(query, byoTavilyKey, options);
  if (keyed.length > 0) return keyed;

  // Primary: DuckDuckGo Lite first (HTML returned 202 blocks in live tests)
  const lite = await searchDuckDuckGoLite(query);
  if (lite.length > 0) return lite;

  // Secondary: DuckDuckGo HTML fallback
  const html = await searchDuckDuckGoHtml(query);
  if (html.length > 0) return html;

  // No fallback to Wikipedia / arXiv / Hacker News indexes.
  // Those returned irrelevant sources for factual questions
  // (for example BLEVE and liquid helium for liquid nitrogen),
  // which breaks strict grounding. Return no sources instead,
  // and the API layer emits an explicit unsourced warning.
  return [];
}

function normalizeUrlForDedup(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (key.toLowerCase().startsWith('utm_') || key === 'ref' || key === 'fbclid' || key === 'gclid') {
        u.searchParams.delete(key);
      }
    }
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname.toLowerCase()}${path}${u.search}`;
  } catch {
    return rawUrl;
  }
}

function extractPageContent(html: string): { title: string; description: string; bodyText: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 180) : '';

  const metaDescMatch =
    html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i) ||
    html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:description["'][^>]*>/i);
  const description = metaDescMatch ? decodeHtmlEntities(metaDescMatch[1]).replace(/\s+/g, ' ').trim() : '';

  // Remove non-content elements
  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Prefer paragraph text for clean readability
  const paragraphs: string[] = [];
  const pRegex = /<(?:p|li|td|th|h1|h2|h3)\b[^>]*>([\s\S]*?)<\/(?:p|li|td|th|h1|h2|h3)>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRegex.exec(cleanedHtml)) !== null) {
    const text = stripTags(m[1]);
    if (text.length >= 28 && !/^cookie|privacy policy|accept all|sign in|log in/i.test(text)) {
      paragraphs.push(text);
    }
    if (paragraphs.join(' ').length > 2600) break;
  }

  const bodyText =
    paragraphs.length > 0
      ? paragraphs.join(' ').slice(0, 2400)
      : stripTags(cleanedHtml).slice(0, 2400);

  return { title, description, bodyText };
}

function isBlockedOrEmptyPage(title: string, text: string): boolean {
  const combined = `${title} ${text}`;
  for (const pattern of BLOCKED_SNIPPET_PATTERNS) {
    if (pattern.test(combined)) return true;
  }
  return text.trim().length < 75;
}

async function verifyCandidate(candidate: CandidateResult): Promise<Omit<VerifiedSource, 'index'> | null> {
  const fetched = await safeFetchPublic(candidate.url, { method: 'GET' }, FETCH_TIMEOUT_MS);
  if (!fetched) return null;

  const { response, finalUrl } = fetched;
  if (!response.ok) return null;

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml') &&
    !contentType.includes('text/plain')
  ) {
    return null;
  }

  const rawBody = await readLimitedText(response, MAX_PAGE_BYTES);
  if (!rawBody || rawBody.trim().length < 60) return null;

  let domain = '';
  try {
    domain = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }

  if (contentType.includes('text/plain')) {
    const plain = rawBody.replace(/\s+/g, ' ').trim();
    if (plain.length < 75) return null;
    return {
      url: finalUrl,
      domain,
      title: candidate.title || domain,
      snippet: (candidate.snippet || plain).slice(0, 240).trim(),
      excerpt: plain.slice(0, 1400),
    };
  }

  const { title, description, bodyText } = extractPageContent(rawBody);
  const effectiveText = bodyText.length >= 80 ? bodyText : `${description} ${candidate.snippet}`.trim();

  if (isBlockedOrEmptyPage(title || candidate.title, effectiveText)) {
    return null;
  }

  const finalTitle = (title && title.length >= 4 ? title : candidate.title || domain).slice(0, 180);
  const rawSnippet =
    (description && description.length >= 50
      ? description
      : candidate.snippet && candidate.snippet.length >= 40
        ? candidate.snippet
        : bodyText) || finalTitle;

  const snippet = rawSnippet.replace(/\s+/g, ' ').trim().slice(0, 240);
  const excerpt = `${description ? `${description} ` : ''}${bodyText}`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);

  return {
    url: finalUrl,
    domain,
    title: finalTitle,
    snippet,
    excerpt: excerpt || snippet,
  };
}

export async function searchAndVerifySources(
  queries: string[],
  byoTavilyKey?: string,
  options: SearchOptions = {}
): Promise<VerifiedSource[]> {
  const limits = DEPTH_LIMITS[options.depth ?? 'checked'];
  const maxSources = Math.min(
    options.maxSources ?? limits.maxSources,
    MAX_VERIFIED_SOURCES
  );
  const uniqueQueries = Array.from(
    new Set(queries.map((q) => q.trim()).filter((q) => q.length > 0))
  ).slice(0, options.maxQueries ?? limits.maxQueries);

  if (uniqueQueries.length === 0) return [];

  // Run search queries in parallel
  const rawResultLists = await Promise.all(
    uniqueQueries.map((q) => searchSingleQuery(q, byoTavilyKey, options))
  );

  // Interleave results across queries so all rewritten perspectives get fair rank
  const interleaved: CandidateResult[] = [];
  const maxLen = Math.max(...rawResultLists.map((list) => list.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of rawResultLists) {
      if (list[i]) interleaved.push(list[i]);
    }
  }

  // Deduplicate by normalized URL and cap at 2 candidates per domain for source diversity
  const seenUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const candidates: CandidateResult[] = [];

  for (const item of interleaved) {
    const norm = normalizeUrlForDedup(item.url);
    if (seenUrls.has(norm)) continue;

    let domain = '';
    try {
      domain = new URL(item.url).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      continue;
    }

    // Skip video-only/social walls that rarely provide verifiable readable text
    if (
      domain === 'youtube.com' ||
      domain === 'youtu.be' ||
      domain === 'facebook.com' ||
      domain === 'instagram.com' ||
      domain === 'tiktok.com' ||
      domain === 'x.com' ||
      domain === 'twitter.com'
    ) {
      continue;
    }

    if (options.filters?.officialOnly && !isOfficialDomain(domain)) continue;

    if (options.filters?.pastYear) {
      // DuckDuckGo fallback date filtering is limited: drop candidates whose
      // snippet only mentions years older than last year. Tavily results
      // were already filtered by time_range on the server side.
      const years = Array.from(item.snippet.matchAll(/\b(19|20)\d{2}\b/g)).map(
        (m) => Number.parseInt(m[0], 10)
      );
      const cutoff = new Date().getFullYear() - 1;
      if (years.length > 0 && Math.max(...years) < cutoff) continue;
    }

    const count = domainCounts.get(domain) ?? 0;
    if (count >= 2) continue;

    seenUrls.add(norm);
    domainCounts.set(domain, count + 1);
    candidates.push(item);

    if (candidates.length >= limits.candidates) break;
  }

  if (candidates.length === 0) return [];

  // Verify candidate URLs live with bounded concurrency (batch of 6)
  const verified: Omit<VerifiedSource, 'index'>[] = [];
  const seenFinalUrls = new Set<string>();
  const batchSize = 6;

  for (let i = 0; i < candidates.length && verified.length < maxSources; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const settled = await Promise.all(batch.map((c) => verifyCandidate(c)));

    for (const item of settled) {
      if (!item) continue;
      const normFinal = normalizeUrlForDedup(item.url);
      if (seenFinalUrls.has(normFinal)) continue;
      seenFinalUrls.add(normFinal);
      if (options.filters?.officialOnly && !isOfficialDomain(item.domain)) continue;
      verified.push(item);
      if (verified.length >= maxSources) break;
    }
  }

  return verified.map((item, idx) => ({
    index: idx + 1,
    ...item,
  }));
}
