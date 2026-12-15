// Voice selection tests with mock browser voices. No network.
// Run: node --experimental-strip-types scripts/test-voice.mjs
const { scoreVoice, rankFemaleVoices, pickVoice, speechChunks, VOICE_PITCH, VOICE_RATE } =
  await import('../src/lib/voice.ts');

let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };

const v = (name, lang = 'en-US', extra = {}) => ({ name, lang, ...extra });

const windows = [
  v('Microsoft David - English (United States)'),
  v('Microsoft Zira - English (United States)'),
  v('Microsoft Aria Online (Natural) - English (United States)'),
  v('Microsoft Jenny Online (Natural) - English (United States)'),
  v('Microsoft Mark - English (United States)'),
];
ok('Aria beats Jenny, Zira and male voices', pickVoice(windows)?.name.includes('Aria'));
ok('male voices excluded from ranking', rankFemaleVoices(windows).every((x) => !/David|Mark/.test(x.name)));
ok('ranking order Aria, Jenny, Zira', rankFemaleVoices(windows).map((x) => x.name.split(' ')[1]).join(',') === 'Aria,Jenny,Zira');

const chrome = [
  v('Google US English'),
  v('Google UK English Female', 'en-GB'),
  v('Google UK English Male', 'en-GB'),
  v('Google हिन्दी', 'hi-IN'),
];
ok('Google UK female picked over US and male', pickVoice(chrome)?.name === 'Google UK English Female');

const mac = [v('Alex'), v('Samantha'), v('Karen', 'en-AU'), v('Moira', 'en-IE'), v('Daniel', 'en-GB')];
ok('Samantha picked on mac list', pickVoice(mac)?.name === 'Samantha');

ok('saved choice wins when present', pickVoice(windows, 'Microsoft Zira - English (United States)')?.name.includes('Zira'));
ok('saved choice gone falls back to best', pickVoice(windows, 'Microsoft Sonia')?.name.includes('Aria'));
ok('saved male choice refused', pickVoice(windows, 'Microsoft David - English (United States)')?.name.includes('Aria'));
ok('no female voice gives null fallback', pickVoice([v('Microsoft David'), v('eSpeak English')]) === null);
ok('empty voice list gives null', pickVoice([]) === null);
ok('robotic engine scores out', scoreVoice(v('eSpeak female')) < 0);
ok('Indian English female boosted', scoreVoice(v('Microsoft Neerja Online (Natural) - English (India)', 'en-IN')) > scoreVoice(v('Microsoft Zira')));

ok('pitch slightly higher', VOICE_PITCH === 1.08);
ok('rate slightly slower', VOICE_RATE === 0.96);
ok('sentences split for pauses', speechChunks('One claim. Another claim! Really? Yes.').length === 4);
ok('single sentence stays one chunk', speechChunks('Just this').length === 1);
ok('empty text no chunks', speechChunks('   ').length === 0);

console.log(`\n${pass} voice tests passed.`);
