// Top-5 improvement tests. Run: node --experimental-strip-types scripts/test-top5.mjs
process.env.TAVILY_API_KEY = 'dummy-tavily-for-test';
const { checkClaim } = await import('../src/lib/check.ts');
const { runEval } = await import('../src/lib/evalClaims.ts');
const { exactQuoteUrl, bestQuote } = await import('../src/lib/quoteLink.ts');
const { classifySource, detectPrimaryRoute } = await import('../src/lib/sourceKind.ts');
const { searchAndVerifySourcesWithStatus } = await import('../src/lib/search.ts');

let pass = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'ok' : 'FAIL'} - ${name}${extra ? ` | ${extra}` : ''}`); if (cond) pass++; else process.exitCode = 1; };
const src = (excerpt) => [{ index: 1, url: 'https://example.org', domain: 'example.org', title: 'Sample', snippet: excerpt, excerpt }];

const scopeCases = [
  ['place', 'Air pollution in India rose by 20 percent last year.', 'Air pollution in Delhi, India rose by 20 percent last year.'],
  ['population', 'The vaccine reduced hospitalisation by 80 percent in children.', 'Reduced hospitalisation by 80 percent in adults over 65.'],
  ['denominator', 'Only 10 percent of students received the scholarship.', 'Only 10 percent of applicants received the scholarship.'],
  ['time', 'Unemployment in the city is 9 percent.', 'Unemployment in the city was 9 percent in 2020 during the lockdown.'],
  ['condition', 'The battery lasts 12 hours.', 'Lasts 12 hours in laboratory tests at low brightness with wifi off.'],
];
for (const [name, claim, passage] of scopeCases) {
  const got = checkClaim(claim, src(passage));
  ok(`scope ${name} blocked`, got.status === 'scope-breach', got.reason);
}
ok('scope true control verifies', checkClaim('Delhi air pollution rose by 20 percent last year.', src('Air pollution in Delhi rose by 20 percent last year.')).status === 'verified');

const ev = runEval();
ok('eval has 200 cases', ev.total === 200);
ok('eval false Verified zero on synthetic set', ev.falseVerified === 0, `${ev.trueVerified}/${ev.supported} recall`);
ok('eval scope classes caught', (ev.byStatus['scope-breach'] ?? 0) === 100);

const quote = bestQuote('Intro text here. Liquid nitrogen boils at -196 °C at standard pressure. More text follows.', 'Liquid nitrogen boils at -196 °C.');
ok('best quote picks exact sentence', quote.includes('Liquid nitrogen boils'));
ok('exact quote link uses text fragment', exactQuoteUrl('https://example.org/page', 'Liquid nitrogen boils at -196 °C at standard pressure.', 'Liquid nitrogen boils').includes('#:~:text='));
ok('source kinds', classifySource('pubmed.ncbi.nlm.nih.gov') === 'Primary' && classifySource('vitbhopal.ac.in') === 'Official' && classifySource('reuters.com') === 'News' && classifySource('example.com') === 'Secondary');
ok('primary routes', detectPrimaryRoute('PubMed clinical trial vaccine patients') === 'medical' && detectPrimaryRoute('SEC filing 10-K revenue') === 'finance' && detectPrimaryRoute('arxiv research paper') === 'academic');

// Mocked Tavily: first 500 (retry), then success; page fetch returns HTML.
let tavilyCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes('api.tavily.com')) {
    tavilyCalls += 1;
    if (tavilyCalls === 1) return new Response('error', { status: 500 });
    return Response.json({ results: [{ url: 'https://example.org/nitrogen', title: 'Nitrogen facts', content: 'Liquid nitrogen boils at -196 °C at standard pressure.' }] });
  }
  if (u.includes('example.org')) {
    return new Response('<html><head><title>Nitrogen facts</title><meta name="description" content="Liquid nitrogen boils at -196 °C at standard pressure and heat from the room makes it boil."></head><body><p>Liquid nitrogen boils at -196 °C at standard pressure. Heat flows from warmer surroundings into the cold liquid, giving molecules enough energy to escape as gas.</p></body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  }
  return realFetch(url, init);
};
try {
  const first = await searchAndVerifySourcesWithStatus(['liquid nitrogen boiling point'], undefined, { depth: 'quick' });
  ok('search retry then Tavily success', first.sources.length === 1 && first.status.retries >= 1, JSON.stringify(first.status));
  ok('search status names provider', first.status.providersTried.some((p) => p.includes('Tavily')));
  ok('verified source labelled', Boolean(first.sources[0]?.kind));
  const second = await searchAndVerifySourcesWithStatus(['liquid nitrogen boiling point'], undefined, { depth: 'quick' });
  ok('search cache second run', second.status.cached === true && tavilyCalls === 2, `tavilyCalls=${tavilyCalls}`);
} finally {
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} top5 tests passed.`);
