// Keyless D01 regression: DuckDuckGo bot-wall must not end a factual
// extractive query at zero sources; Wikipedia fallback must return fetched
// sources. Run mocked (no network, no keys):
//   node --experimental-strip-types scripts/test-keyless-d01.mjs
// Run live keyless against real DuckDuckGo/Wikipedia:
//   D01_LIVE=1 node --experimental-strip-types scripts/test-keyless-d01.mjs
for (const key of ['TAVILY_API_KEY', 'SERPER_API_KEY', 'BRAVE_API_KEY', 'GROQ_API_KEY']) {
  delete process.env[key];
}
const {
  searchAndVerifySourcesWithStatus,
  parseDuckDuckGoLite,
  parseDuckDuckGoHtml,
  parseDuckDuckGoGeneric,
  isDuckDuckGoBotWall,
  isFactualQuery,
  cleanWikipediaQuery,
} = await import('../src/lib/search.ts');

let pass = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'ok' : 'FAIL'} - ${name}${extra ? ` | ${extra}` : ''}`);
  if (cond) pass += 1;
  else process.exitCode = 1;
};
const QUERY = 'What is the boiling point of liquid nitrogen in Kelvin?';

// --- Parser units ---
const liteHtml = `<table>
<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FLiquid_nitrogen&amp;rut=abc" class='result-link'>Liquid nitrogen - Wikipedia</a></td></tr>
<tr><td class='result-snippet'>Liquid nitrogen has a boiling point of about -196 C (77 K).</td></tr>
</table>`;
const lite = parseDuckDuckGoLite(liteHtml);
ok('DDG lite class parser', lite.length === 1 && lite[0].url === 'https://en.wikipedia.org/wiki/Liquid_nitrogen' && lite[0].snippet.includes('77 K'), JSON.stringify(lite));

const genericHtml = `<div><a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fnitrogen">Nitrogen facts</a>
<span>Liquid nitrogen boils at 77 kelvin at standard pressure, a very cold liquid indeed.</span></div>
<a href="https://duckduckgo.com/about">About DuckDuckGo</a>`;
const generic = parseDuckDuckGoGeneric(genericHtml);
ok('DDG generic parser fallback (no result classes)', generic.length === 1 && generic[0].url === 'https://example.org/nitrogen' && generic[0].snippet.includes('77 kelvin'), JSON.stringify(generic));

const htmlMarkup = `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fa">Result A title</a>
<a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">Snippet text for result A here.</a>`;
ok('DDG html class parser', parseDuckDuckGoHtml(htmlMarkup)[0]?.url === 'https://example.org/a');

const botWall = `<html><title>DuckDuckGo</title><body>Unfortunately, bots use DuckDuckGo too. Please complete the following challenge to confirm this search was made by a human.</body></html>`;
ok('DDG bot wall detected, parses to zero', isDuckDuckGoBotWall(botWall) && parseDuckDuckGoLite(botWall).length === 0 && parseDuckDuckGoGeneric(botWall).length === 0);

ok('factual gate accepts D01', isFactualQuery(QUERY));
ok('factual gate rejects live/news', !isFactualQuery('latest news today') && !isFactualQuery('current price of gold today'));
ok('wiki query cleaning drops stopwords+units', cleanWikipediaQuery(QUERY, true) === 'boiling point liquid nitrogen', cleanWikipediaQuery(QUERY, true));

// --- Mocked chain: DDG bot-walled, Wikipedia API answers, page fetch blocked ---
const realFetch = globalThis.fetch;
const progress = [];
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('duckduckgo.com')) {
    return new Response(botWall, { status: 202, headers: { 'content-type': 'text/html' } });
  }
  if (u.includes('en.wikipedia.org/w/api.php')) {
    return Response.json({
      query: {
        pages: [
          {
            title: 'Liquid nitrogen',
            fullurl: 'https://en.wikipedia.org/wiki/Liquid_nitrogen',
            index: 1,
            extract:
              'Liquid nitrogen is nitrogen in a liquid state at an extremely low temperature. It is a colorless clear liquid with a density of 0.807 g/mL at its boiling point (77.3 K) and a dielectric constant of 1.43. Liquid nitrogen is often referred to by the abbreviation LN2.',
          },
          {
            title: 'Liquid helium',
            fullurl: 'https://en.wikipedia.org/wiki/Liquid_helium',
            index: 2,
            extract:
              'Liquid helium is a physical state of helium at very low temperatures at standard atmospheric pressures. Liquid helium may show superfluidity at extremely low temperature.',
          },
        ],
      },
    });
  }
  if (u.includes('en.wikipedia.org/wiki/')) {
    return new Response('blocked', { status: 500, headers: { 'content-type': 'text/html' } });
  }
  return new Response('not found', { status: 404 });
};
try {
  const { sources, status } = await searchAndVerifySourcesWithStatus([QUERY], undefined, {
    depth: 'checked',
    onProgress: (p) => progress.push(p),
  });
  ok('D01 mocked: fetched sources returned keyless', sources.length >= 1, JSON.stringify(status));
  ok('D01 mocked: top source is Liquid nitrogen via Wikipedia', sources[0]?.title === 'Liquid nitrogen' && sources[0]?.provider === 'Wikipedia', JSON.stringify(sources[0] ?? null));
  ok('D01 mocked: excerpt carries 77.3 K from fetched extract', /77\.3 K/.test(sources[0]?.excerpt ?? ''));
  ok('D01 mocked: status.sourcesUsed matches sources', status.sourcesUsed === sources.length && status.verified === sources.length);
  ok('D01 mocked: providersTried names Wikipedia', status.providersTried.includes('Wikipedia'), status.providersTried.join(' -> '));
  ok(
    'progress events carry real searching/reading counts',
    progress.some((p) => p.stage === 'searching') &&
      progress.some((p) => p.stage === 'reading' && p.candidates >= 1) &&
      progress.at(-1)?.sourcesUsed === sources.length,
    JSON.stringify(progress)
  );
} finally {
  globalThis.fetch = realFetch;
}

if (process.env.D01_LIVE === '1') {
  const liveProgress = [];
  // Distinct phrasing so the mocked run's in-process caches cannot serve
  // this "live" result; the network chain really runs.
  const LIVE_QUERY = 'At what temperature in kelvin does liquid nitrogen boil?';
  const { sources, status } = await searchAndVerifySourcesWithStatus([LIVE_QUERY], undefined, {
    depth: 'checked',
    onProgress: (p) => liveProgress.push(`${p.stage}:candidates=${p.candidates},sourcesUsed=${p.sourcesUsed}`),
  });
  console.log(`live status: ${JSON.stringify(status)}`);
  for (const s of sources) console.log(`live source [${s.index}] ${s.provider ?? '?'} ${s.title} ${s.url} :: ${s.snippet.slice(0, 160)}`);
  console.log(`live progress: ${liveProgress.join(' | ')}`);
  ok('D01 live keyless: at least one fetched source', sources.length >= 1);
  ok(
    'D01 live keyless: a source passage mentions nitrogen boiling / 77 K',
    sources.some((s) => /nitrogen/i.test(`${s.title} ${s.excerpt}`) && /(77|boiling)/i.test(s.excerpt))
  );
}

console.log(`\n${pass} keyless D01 tests passed.`);
