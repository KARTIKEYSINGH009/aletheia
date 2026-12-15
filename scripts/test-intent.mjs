// Intent routing tests. No network: model classifier fetch is mocked.
// Run: node --experimental-strip-types scripts/test-intent.mjs
import { readFileSync, existsSync } from 'node:fs';

const { classifyIntent, cannedChatReply, parseModelIntent, ALETHEIA_CAPABILITIES_REPLY } =
  await import('../src/lib/intent.ts');
const { classifyIntentWithModel, INTENT_CLASSIFIER_MAX_TOKENS } =
  await import('../src/lib/llm.ts');

let pass = 0;
let total = 0;
const ok = (name, cond) => {
  total++;
  console.log((cond ? 'ok' : 'FAIL') + ' - ' + name);
  if (cond) pass++;
  else process.exitCode = 1;
};
const intent = (q, kind) => classifyIntent(q, kind).intent;

// Screenshot regression first: self questions are chat, never research.
const chatCases = [
  'what can u do?',
  'what can you do',
  'What all can you do for me?',
  'who are you?',
  'help',
  'help me',
  'features',
  'capabilities',
  'what are your features?',
  'what capabilities do you have?',
  'how do you work?',
  'how does this work?',
  'how do I use you?',
  'who made you?',
  'are you an AI?',
  'do you have feelings?',
  'tell joke',
  'tell me a joke',
  'chat',
  'feelings',
  'Heyyy Aletheia, How r u?',
  'hi',
  'good morning',
  'how are you?',
  'thanks',
  'thank you so much',
  'write a poem about the moon',
  'what is your favourite colour?',
  'I am feeling sad today',
  'I feel stressed',
  'bye',
  'what do you think about foxes?',
  'should I study DSA or Java first?',
  'plan my day',
  'brainstorm birthday ideas',
  'translate hello to Hindi',
  'write code to reverse a list in Python',
  'my name is Kartikey',
  'can you talk?',
  'change your voice',
  'do you remember me?',
];
for (const q of chatCases) ok(`chat: ${q}`, intent(q) === 'chat');

const researchCases = [
  'Why did Einstein win the Nobel Prize for relativity?',
  'What is the boiling point of liquid nitrogen?',
  'Is the Earth flat?',
  'Latest news on the election today',
  'Check this claim: Delhi pollution rose 20 percent',
  'Explain how photosynthesis works',
  'The population of India is 1.4 billion people',
  'What features did ChatGPT launch today?',
  'can you check this claim: the earth is flat',
  'help me understand photosynthesis',
  'Who is the prime minister of India?',
  'When was the Eiffel Tower built?',
  'How many people live in Tokyo?',
  'Compare Redis and Memcached',
  'What is the price of gold today?',
  'Verify that vaccines cause autism',
  'How does a transformer model work?',
  'Delhi air pollution increased by 20 percent last year',
  'Is it true that Einstein failed maths?',
  'What is the capital of Australia?',
];
for (const q of researchCases) ok(`research: ${q}`, intent(q) === 'research');

const ambiguousCases = ['that thing', 'what about it', 'and then', 'Einstein', 'go on', 'more'];
for (const q of ambiguousCases) {
  const result = classifyIntent(q);
  ok(`ambiguous needs model: ${q}`, result.intent === 'ambiguous' && result.needsModel === true);
}

ok('paste always research, even a greeting', intent('hi there', 'paste') === 'research');
ok('paste always research, even what can u do', intent('what can u do', 'paste') === 'research');
ok('clear chat never needs model', classifyIntent('what can u do?').needsModel !== true);
ok('clear research never needs model', classifyIntent('latest news today').needsModel !== true);

// Self knowledge replies: accurate, no other Aletheia products.
const capabilities = cannedChatReply('what can u do?', 'chat');
ok('capabilities reply is the self-knowledge reply', capabilities === ALETHEIA_CAPABILITIES_REPLY);
ok('capabilities mentions Paste and Check', capabilities.includes('Paste and Check'));
ok('capabilities mentions free stack and own key', /free provider stack/.test(capabilities) && /your own key/.test(capabilities));
ok('capabilities has no unrelated Aletheia products', !/mathematical research|theological|infrastructure market|accessibility/i.test(capabilities));
ok('who are you reply names Kartikey product', /Aletheia/.test(cannedChatReply('who are you?', 'chat')));
ok('who made you reply credits Kartikey Singh', cannedChatReply('who made you?', 'chat').includes('Kartikey Singh'));
ok('how do you work reply explains checking', /live sources/.test(cannedChatReply('how do you work?', 'chat')));
ok('help reply is capabilities', cannedChatReply('help', 'chat') === ALETHEIA_CAPABILITIES_REPLY);
ok('ambiguous reply asks one question with verify offer', /verify/.test(cannedChatReply('that thing', 'ambiguous')));
ok('joke canned reply is a joke', cannedChatReply('tell me a joke', 'chat').includes('fox'));

// Model classifier parsing.
ok('parse model chat JSON', parseModelIntent('{"intent":"chat","reason":"small talk"}').intent === 'chat');
ok('parse model research JSON', parseModelIntent('{"intent":"research","reason":"factual"}').intent === 'research');
ok('parse model plain word', parseModelIntent('research').intent === 'research');
ok('parse model garbage is null', parseModelIntent('no idea at all') === null);

// Model classifier call: mocked fetch, cheap budget, history passed.
const provider = {
  provider: 'groq', kind: 'openai', model: 'openai/gpt-oss-20b',
  endpoint: 'https://example.invalid/v1/chat/completions',
  headers: { 'Content-Type': 'application/json' },
  byo: false, free: true, maxOutputTokens: 4096,
};
let calls = [];
let replies = [];
globalThis.fetch = async (_url, init) => {
  calls.push(JSON.parse(init.body));
  const content = replies.shift() ?? '';
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }), text: async () => '' };
};
const fallback = classifyIntent('that thing');

replies = ['{"intent":"research","reason":"continues factual thread"}'];
let result = await classifyIntentWithModel(
  'that thing',
  [{ role: 'user', content: 'Why did Einstein win the Nobel Prize?' }],
  provider,
  fallback
);
ok('model upgrades ambiguous to research', result.intent === 'research');
ok('classifier is one cheap call', calls.length === 1 && calls[0].max_tokens === INTENT_CLASSIFIER_MAX_TOKENS && INTENT_CLASSIFIER_MAX_TOKENS <= 400);
ok('classifier prompt carries history and self rule', JSON.stringify(calls[0]).includes('Einstein') && JSON.stringify(calls[0]).includes('what can u do'));

calls = []; replies = ['{"intent":"chat","reason":"small talk"}'];
result = await classifyIntentWithModel('go on', [], provider, fallback);
ok('model can settle ambiguous as chat', result.intent === 'chat');

calls = []; replies = ['garbage with no verdict'];
result = await classifyIntentWithModel('that thing', [], provider, fallback);
ok('unusable model reply falls back ambiguous', result.intent === 'ambiguous');

result = await classifyIntentWithModel('that thing', [], null, fallback);
ok('no provider falls back ambiguous, no call', result.intent === 'ambiguous' && calls.length === 1);

// Server provider failure falls back; BYO failure is loud.
globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => 'boom' });
result = await classifyIntentWithModel('that thing', [], provider, fallback);
ok('server classifier failure falls back ambiguous', result.intent === 'ambiguous');
let threw = false;
try {
  await classifyIntentWithModel('that thing', [], { ...provider, byo: true }, fallback);
} catch { threw = true; }
ok('BYO classifier failure throws loudly', threw);

// Say this next: UI and generation removed entirely.
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
ok('FollowUps component deleted', !existsSync(new URL('../src/components/FollowUps.tsx', import.meta.url)));
ok('no Say this next in page or AnswerView', !/Say this next|FollowUps/.test(read('../src/app/page.tsx') + read('../src/components/AnswerView.tsx')));
ok('no follow-up generation in llm', !/generateFollowups|buildDeterministicFollowups/.test(read('../src/lib/llm.ts')));
ok('route never generates or sends followups', !/generateFollowups|send\('followups'/.test(read('../src/app/api/ask/route.ts')));
ok('chat prompt carries self knowledge', read('../src/lib/llm.ts').includes('ALETHEIA_SELF_KNOWLEDGE'));

console.log(`${pass}/${total} intent tests passed.`);
