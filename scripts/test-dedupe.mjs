// Premise/direct near-duplicate removal tests. No network.
// Run: node --experimental-strip-types scripts/test-dedupe.mjs
const { dedupeDirectAgainstPremise, isRestatement } = await import('../src/lib/dedupeText.ts');

let pass = 0;
const ok = (name, cond) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (cond) pass++; else process.exitCode = 1; };

const premise =
  'The premise is incorrect. Einstein did not win the Nobel Prize for relativity. ' +
  'He was awarded the 1921 Nobel Prize in Physics for his discovery of the law of the photoelectric effect.';
const directDuplicate =
  'Einstein received the 1921 Nobel Prize in Physics for his discovery of the law of the photoelectric effect, not for relativity.';

ok('near-duplicate direct answer is suppressed', dedupeDirectAgainstPremise(premise, directDuplicate) === null);
ok('exact duplicate is suppressed', dedupeDirectAgainstPremise(premise, premise) === null);

const directNew =
  'The prize was announced a year late, in 1922, because no candidate met the threshold in 1921.';
ok('direct answer with new facts is kept whole', dedupeDirectAgainstPremise(premise, directNew) === directNew);

const directMixed = directDuplicate + ' ' + directNew;
ok(
  'mixed direct answer keeps only the new sentence',
  dedupeDirectAgainstPremise(premise, directMixed) === directNew
);

ok('no premise keeps direct untouched', dedupeDirectAgainstPremise(null, directDuplicate) === directDuplicate);
ok('no direct stays null', dedupeDirectAgainstPremise(premise, null) === null);

ok(
  'negation flip is not a restatement',
  !isRestatement(
    'Einstein won the Nobel Prize for relativity and the photoelectric effect work.',
    'Einstein did not win the Nobel Prize for relativity or the photoelectric effect work.'
  )
);
ok(
  'new number is not a restatement',
  !isRestatement(
    'Einstein received the 1922 Nobel Prize in Physics for the photoelectric effect, not relativity.',
    premise
  )
);
ok(
  'unrelated sentence is not a restatement',
  !isRestatement('Liquid nitrogen boils at 77 kelvin under standard pressure.', premise)
);
ok(
  'short sentence is never suppressed',
  dedupeDirectAgainstPremise(premise, 'Not relativity.') === 'Not relativity.'
);

console.log(pass + ' dedupe tests passed.');
