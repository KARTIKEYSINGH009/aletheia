// Chat reply completeness + status tests. No network: fetch is mocked.
// Run: node --experimental-strip-types scripts/test-chat-reply.mjs
import { readFileSync } from 'node:fs';

const { generateChatReply, isCompleteChatReply, trimToCompleteSentences, CHAT_MAX_TOKENS } =
  await import('../src/lib/llm.ts');

let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };

ok('chat token budget is generous', CHAT_MAX_TOKENS >= 1600);
ok('complete sentence detected', isCompleteChatReply('Hi there. How are you?'));
ok('mid sentence detected', !isCompleteChatReply('Hi there. I was just think'));
ok('guard drops dangling fragment', trimToCompleteSentences('Hi there. I was just think') === 'Hi there.');
ok('guard with no complete sentence returns empty', trimToCompleteSentences('Hi there I was') === '');
ok('guard leaves complete reply alone', trimToCompleteSentences('All good here.') === 'All good here.');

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

// Truncated first reply, continuation completes it.
replies = ['Hiii, I am doing well. I was just checking the', 'trails from earlier. How are you?'];
let reply = await generateChatReply('Hiii how r u?', [], provider, 'chat', 'canned.');
ok('truncated reply gets completed, not shown mid sentence', reply.endsWith('How are you?') && isCompleteChatReply(reply));
ok('continuation call was made', calls.length === 2);
ok('chat requests the full token budget', calls.every((c) => c.max_tokens === CHAT_MAX_TOKENS));

// Continuation also truncated: guard trims to last complete sentence.
calls = []; replies = ['Doing well, thanks. And I was about to', 'mention the thing I'];
reply = await generateChatReply('hi', [], provider, 'chat', 'canned.');
ok('still-truncated reply trimmed to complete sentence', reply === 'Doing well, thanks.');

// No complete sentence at all: canned fallback, never a fragment.
calls = []; replies = ['Well I was just', 'about to say'];
reply = await generateChatReply('hi', [], provider, 'chat', 'canned reply.');
ok('fragment-only reply falls back to canned', reply === 'canned reply.');

// Complete first reply: single call.
calls = []; replies = ['Hiii. I am good. How are you?'];
reply = await generateChatReply('hi', [], provider, 'chat', 'canned.');
ok('complete reply needs no continuation', calls.length === 1 && reply === 'Hiii. I am good. How are you?');

// Status language: chat turn never speaks research.
const agent = readFileSync(new URL('../src/lib/agent.ts', import.meta.url), 'utf8');
ok('running chat line is Thinking', agent.includes("return turn.status === 'completed' || turn.status === 'error' ? 'One moment.' : 'Thinking...';"));
const page = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
const askBox = readFileSync(new URL('../src/components/AskBox.tsx', import.meta.url), 'utf8');
ok('composer shows no status during chat', page.includes('? lastTurnIsChat\n      ? undefined'));
ok('research SSE events guarded off chat turns', (page.match(/if \(turnIntent !== 'research'\) return;/g) ?? []).length >= 6);
ok('header chat status Thinking/Replying', page.includes("'THINKING'") && page.includes("'REPLYING'"));
ok('askbox fallback is Thinking, not Searching', askBox.includes(": 'Thinking...'}") && !askBox.includes(": 'Searching live sources...'}"));

console.log(`${pass} chat-reply tests passed.`);
