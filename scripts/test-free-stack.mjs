// Free provider stack tests with mocked fetch. No real keys or network.
// Run: node --experimental-strip-types scripts/test-free-stack.mjs
process.env.GROQ_API_KEY = 'dummy-groq';
process.env.GEMINI_API_KEY = 'dummy-gemini';
process.env.ZAI_API_KEY = 'dummy-zai';
process.env.CLOUDFLARE_API_TOKEN = 'dummy-cloudflare-token';
process.env.CLOUDFLARE_ACCOUNT_ID = 'dummy-account-id';
process.env.OPENROUTER_API_KEY = 'dummy-openrouter';
process.env.SERVER_KEY_MAX_OUTPUT_TOKENS = '321';
process.env.SERVER_KEY_RATE_PER_MINUTE = '2';

const { getModelsConfig, resolveProvider, getFallbackProviders, rewriteSearchQueries, buildExtractiveAnswer } = await import('../src/lib/llm.ts');
const { checkServerKeyUse, resetServerKeyCounters, serverKeyLimits } = await import('../src/lib/rateLimit.ts');
let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };

const config = getModelsConfig();
ok('all five free providers configured', JSON.stringify(config.freeProviders) === JSON.stringify(['groq','gemini','zai','cloudflare','openrouter']));
ok('default is free auto rotation', config.defaultModel === 'free:auto');
ok('models response leaks no dummy keys', !JSON.stringify(config).includes('dummy-'));
ok('free labels and Gemini warning present', config.models.some(m => m.provider === 'gemini' && m.free && /improve Google/.test(m.note || '')));
ok('rotation starts across providers', resolveProvider('free:auto')?.provider === 'groq' && resolveProvider('free:auto')?.provider === 'gemini');
ok('server output cap applied', resolveProvider('groq:openai/gpt-oss-20b')?.maxOutputTokens === 321 && serverKeyLimits().maxOutputTokens === 321);
ok('BYO Gemini overrides server', resolveProvider('gemini:gemini-3.5-flash-lite', 'visitor-gemini')?.apiKey === 'visitor-gemini');
const cfByo = resolveProvider('cloudflare:@cf/openai/gpt-oss-20b', 'visitor-cf-token', { cloudflareAccountId: 'visitor-account' });
ok('BYO Cloudflare uses visitor token and account endpoint', cfByo?.byo === true && cfByo.endpoint.includes('/accounts/visitor-account/'));
ok('BYO has no server failover', getFallbackProviders(cfByo).length === 0);
ok('server provider failover excludes itself', getFallbackProviders(resolveProvider('groq:openai/gpt-oss-20b')).map(p => p.provider).join(',') === 'gemini,zai,cloudflare,openrouter');

// Mock 429 on Groq, success on Gemini. Capture output cap.
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), body: JSON.parse(init.body) });
  if (String(url).includes('api.groq.com')) return new Response('rate limited', { status: 429 });
  return Response.json({ choices: [{ message: { content: '{"queries":["liquid nitrogen boiling point"]}' } }] });
};
const queries = await rewriteSearchQueries('boiling point?', [], resolveProvider('groq:openai/gpt-oss-20b'));
ok('429 fails over to next free provider', calls.length === 2 && calls[1].url.includes('generativelanguage.googleapis.com') && queries[0].includes('liquid nitrogen'));
ok('mock request respects output cap', calls.every(c => c.body.max_tokens <= 321));

resetServerKeyCounters();
ok('Deep blocked on shared free stack', checkServerKeyUse({ ip: '1.1.1.1', kind: 'ask', depth: 'deep', queryLength: 10 }).status === 403);
ok('input cap blocked', checkServerKeyUse({ ip: '1.1.1.1', kind: 'ask', depth: 'checked', queryLength: 1001 }).status === 413);
checkServerKeyUse({ ip: '1.1.1.1', kind: 'ask', depth: 'checked', queryLength: 10 });
checkServerKeyUse({ ip: '1.1.1.1', kind: 'ask', depth: 'checked', queryLength: 10 });
ok('per-IP minute cap blocked', checkServerKeyUse({ ip: '1.1.1.1', kind: 'ask', depth: 'checked', queryLength: 10 }).status === 429);
ok('extractive fallback builds labelled answer', /Extractive mode/.test(buildExtractiveAnswer('liquid nitrogen', [{index:1,url:'https://example.com',domain:'example.com',title:'Nitrogen',snippet:'Liquid nitrogen boils at 77 K.',excerpt:'Liquid nitrogen boils at 77 K at standard pressure.'}])));

// No-key config in a fresh module state is covered by env removal + config logic.
for (const k of ['GROQ_API_KEY','GEMINI_API_KEY','ZAI_API_KEY','CLOUDFLARE_API_TOKEN','CLOUDFLARE_ACCOUNT_ID','OPENROUTER_API_KEY']) delete process.env[k];
const empty = getModelsConfig();
ok('no server keys defaults extractive', empty.freeProviders.length === 0 && empty.defaultModel === 'extractive:live' && resolveProvider('free:auto') === null);

console.log(pass + ' free-stack tests passed.');
