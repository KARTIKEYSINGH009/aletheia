// Public checker eval. Run: node --experimental-strip-types scripts/eval-checker.mjs
import { runEval } from '../src/lib/evalClaims.ts';

const result = runEval();
console.log(JSON.stringify(result, null, 2));
console.log(
  `\n${result.total} labelled synthetic cases: recall ${(result.citationRecall * 100).toFixed(1)}%, ` +
  `precision ${(result.citationPrecision * 100).toFixed(1)}%, false-Verified ${result.falseVerified}/${result.unsupported}.`
);
if (result.total !== 200) process.exitCode = 1;
