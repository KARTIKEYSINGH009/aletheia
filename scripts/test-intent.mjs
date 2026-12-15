// Intent routing tests. No network.
// Run: node --experimental-strip-types scripts/test-intent.mjs
const { classifyIntent, cannedChatReply } = await import('../src/lib/intent.ts');

let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };
const intent = (q, kind) => classifyIntent(q, kind).intent;

for (const q of ['hi', 'Hello!', 'hey Aletheia', 'good morning', 'how are you?', 'thanks', 'thank you so much', 'tell me a joke', 'who are you?', 'write a poem about the moon', 'what is your favourite colour?', 'I am feeling sad today', 'bye']) {
  ok(`chat: ${q}`, intent(q) === 'chat');
}
for (const q of [
  'Why did Einstein win the Nobel Prize for relativity?',
  'What is the boiling point of liquid nitrogen?',
  'Is the Earth flat?',
  'Latest news on the election today',
  'Check this claim: Delhi pollution rose 20 percent',
  'Explain how photosynthesis works',
  'The population of India is 1.4 billion people',
]) {
  ok(`research: ${q}`, intent(q) === 'research');
}
ok('paste always research, even a greeting', intent('hi there', 'paste') === 'research');
ok('ambiguous short vague', intent('that thing') === 'ambiguous');
ok('ambiguous reply asks one question with verify offer', /verify/.test(cannedChatReply('that thing', 'ambiguous')));
ok('greeting canned reply has no sources claim', !/source|verified|proof/i.test(cannedChatReply('hi', 'chat').replace('verify it', '')));
ok('joke canned reply is a joke', cannedChatReply('tell me a joke', 'chat').includes('fox'));
console.log(`${pass} intent tests passed.`);
