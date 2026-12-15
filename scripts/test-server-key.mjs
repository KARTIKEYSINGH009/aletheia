// Server Groq key tests. Run: node --experimental-strip-types scripts/test-server-key.mjs
process.env.GROQ_API_KEY = 'dummy-server-key-for-test';
process.env.SERVER_KEY_RATE_PER_MINUTE = '2';
const { getModelsConfig, resolveProvider } = await import('../src/lib/llm.ts');
const { checkServerKeyUse, resetServerKeyCounters } = await import('../src/lib/rateLimit.ts');

let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };

const config = getModelsConfig();
ok('models flips Groq available with server env', config.hasGroqKey === true && config.models.filter(m => m.provider === 'groq').every(m => m.available));
ok('models response contains no key value', !JSON.stringify(config).includes('dummy-server-key-for-test'));

const server = resolveProvider('groq:openai/gpt-oss-20b', '');
ok('no BYO selects server key', server?.apiKey === 'dummy-server-key-for-test' && server.byo === false);
const byo = resolveProvider('groq:openai/gpt-oss-20b', 'visitor-own-key');
ok('BYO overrides server key', byo?.apiKey === 'visitor-own-key' && byo.byo === true);

resetServerKeyCounters();
ok('deep blocked on shared key', checkServerKeyUse({ ip: '1.2.3.4', kind: 'ask', depth: 'deep', queryLength: 10 }).ok === false);
ok('long question blocked on shared key', checkServerKeyUse({ ip: '1.2.3.4', kind: 'ask', depth: 'checked', queryLength: 5000 }).ok === false);
ok('rate limit allows 2/min', checkServerKeyUse({ ip: '1.2.3.4', kind: 'ask', depth: 'checked', queryLength: 10 }).ok === true
  && checkServerKeyUse({ ip: '1.2.3.4', kind: 'ask', depth: 'checked', queryLength: 10 }).ok === true);
const limited = checkServerKeyUse({ ip: '1.2.3.4', kind: 'ask', depth: 'checked', queryLength: 10 });
ok('rate limit blocks third with honest error', limited.ok === false && limited.status === 429 && /own free key/.test(limited.error));
ok('other IP unaffected', checkServerKeyUse({ ip: '5.6.7.8', kind: 'ask', depth: 'checked', queryLength: 10 }).ok === true);

console.log(pass + ' server-key tests passed.');
