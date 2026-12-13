import assert from 'node:assert/strict';
import { checkClaim } from '../src/lib/check.ts';

const src = (excerpt, domain = 'example.org') => [
  { index: 1, url: `https://${domain}`, domain, title: 'Sample', snippet: excerpt, excerpt },
];

let passed = 0;
function expect(name, claim, sources, status) {
  const got = checkClaim(claim, sources);
  assert.equal(got.status, status, `${name}: expected ${status}, got ${got.status} (${got.reason})`);
  console.log(`ok - ${name}: ${got.label} | ${got.reason}`);
  passed += 1;
}

expect(
  'matching number verifies',
  'Liquid nitrogen boils at 77.36 K at one atmosphere of pressure.',
  src('Nitrogen boils at 77.36 K at one atmosphere of pressure. Its critical temperature is 126.2 K.'),
  'verified'
);
expect(
  'invented number fails',
  'Liquid nitrogen boils at 90 K at one atmosphere of pressure.',
  src('Nitrogen boils at 77.36 K at one atmosphere of pressure.'),
  'contradicted'
);
expect(
  'wrong year fails',
  'The treaty was signed in 1947 by both countries.',
  src('The treaty was signed in 1951 by both countries after long talks.'),
  'contradicted'
);
expect(
  'matching year verifies',
  'The treaty was signed in 1951 by both countries after long talks.',
  src('The treaty was signed in 1951 by both countries after long talks.'),
  'verified'
);
expect(
  'irrelevant citation is weak',
  'Photosynthesis converts sunlight into chemical energy in plant leaves.',
  src('The city council approved the new parking budget on Tuesday evening.'),
  'weak'
);
expect(
  'paraphrase with no numbers verifies',
  'His school marks in maths and physics were top grades.',
  src('His schooling was unhappy, though his grades in mathematics and physics were exceptionally high throughout.'),
  'verified'
);
expect(
  'uncited claim is not found',
  'He also taught himself geometry from a textbook.',
  [],
  'not-found'
);
expect(
  'unit mismatch fails',
  'The tank holds 50 kg of fuel for the journey.',
  src('The tank holds 50 litres of fuel for the journey.'),
  'contradicted'
);
expect(
  'negation mismatch stays weak',
  'Einstein did not fail mathematics at school in Munich.',
  src('Einstein studied mathematics at school in Munich and his grades were exceptionally high.'),
  'weak'
);
expect(
  'entity mismatch is weak',
  'Curie discovered radium while working in Paris laboratories.',
  src('The laboratory in the capital published new results on radioactivity this year.'),
  'weak'
);

console.log(`\n${passed} checker tests passed.`);
