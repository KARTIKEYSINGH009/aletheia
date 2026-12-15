import { checkClaim, type ClaimStatus } from './check.ts';
import type { SourceItem } from './types.ts';

export interface EvalCase {
  id: string;
  klass: string;
  claim: string;
  passage: string;
  /** True only when the passage genuinely supports the claim as written. */
  supported: boolean;
}

const cities = ['Delhi', 'Mumbai', 'Bhopal', 'London', 'Kerala', 'Punjab', 'Gujarat', 'Karnataka', 'Canada', 'France', 'Germany', 'Japan', 'China', 'Australia', 'Nepal', 'Pakistan', 'Bangladesh', 'America', 'Britain', 'England'];
const topics = ['air pollution', 'bus ridership', 'library visits', 'rainfall', 'school enrolment', 'hospital admissions', 'water use', 'road repairs', 'market sales', 'park visits'];
const groups: Array<[string, string]> = [
  ['children', 'adults'], ['students', 'applicants'], ['women', 'men'], ['patients', 'workers'],
  ['teachers', 'farmers'], ['residents', 'citizens'], ['voters', 'households'], ['employees', 'companies'],
  ['infants', 'teenagers'], ['seniors', 'adults'],
];

function buildCases(): EvalCase[] {
  const cases: EvalCase[] = [];
  const add = (klass: string, i: number, claim: string, passage: string, supported: boolean) =>
    cases.push({ id: `${klass}-${i + 1}`, klass, claim, passage, supported });

  for (let i = 0; i < 20; i++) {
    const city = cities[i];
    const topic = topics[i % topics.length];
    const n = 12 + i * 3;
    add('supported', i, `${topic} in ${city} rose by ${n} percent last year.`,
      `Official figures show ${topic} in ${city} rose by ${n} percent last year.`, true);
    add('paraphrased', i, `${city} saw ${topic} climb ${n} percent in the past year.`,
      `${topic} in ${city} rose by ${n} percent last year, official figures show.`, true);
    add('number-swapped', i, `${topic} in ${city} rose by ${n + 17} percent last year.`,
      `Official figures show ${topic} in ${city} rose by ${n} percent last year.`, false);
    add('entity-swapped', i, `Curie discovered radium while working in ${city} laboratories.`,
      'The laboratory in the capital published new results on radioactivity this year.', false);
    add('negated', i, `Einstein did not study mathematics at school in ${city}.`,
      `Einstein studied mathematics at school in ${city} and his grades were exceptionally high.`, false);
    add('place-widened', i, `Air pollution in India rose by ${n} percent last year.`,
      `Air pollution in ${i % 2 ? 'Mumbai' : 'Delhi'}, India rose by ${n} percent last year.`, false);
    const [claimGroup, passageGroup] = groups[i % groups.length];
    add('population-swapped', i, `The programme reduced hospitalisation by ${n} percent in ${claimGroup}.`,
      `The programme reduced hospitalisation by ${n} percent in ${passageGroup}.`, false);
    add('denominator-swapped', i, `Only ${n} percent of ${claimGroup} received the scholarship.`,
      `Only ${n} percent of ${passageGroup} received the scholarship.`, false);
    add('time-widened', i, `Unemployment in ${city} is ${5 + (i % 7)} percent.`,
      `Unemployment in ${city} was ${5 + (i % 7)} percent in ${2018 + (i % 4)} during the lockdown.`, false);
    add('condition-dropped', i, `The battery lasts ${8 + (i % 9)} hours.`,
      `The battery lasts ${8 + (i % 9)} hours in laboratory tests at low brightness with wifi off.`, false);
  }
  return cases;
}

/** 200 labelled synthetic cases, 10 classes x 20. Seed rows include the
 *  five scope-breach probe cases. Synthetic, disclosed as such in Proof. */
export const EVAL_CASES: EvalCase[] = buildCases();

export interface EvalResult {
  total: number;
  supported: number;
  unsupported: number;
  verified: number;
  trueVerified: number;
  falseVerified: number;
  citationRecall: number;
  citationPrecision: number;
  falseVerifiedRate: number;
  byClass: Array<{ klass: string; total: number; verified: number; falseVerified: number }>;
  byStatus: Record<string, number>;
}

export function runEval(cases: EvalCase[] = EVAL_CASES): EvalResult {
  const byClass = new Map<string, { klass: string; total: number; verified: number; falseVerified: number }>();
  const byStatus: Record<string, number> = {};
  let verified = 0, trueVerified = 0, falseVerified = 0;
  for (const c of cases) {
    const source: SourceItem = {
      index: 1, url: 'https://example.org/eval', domain: 'example.org',
      title: 'Eval passage', snippet: c.passage, excerpt: c.passage,
    };
    const status: ClaimStatus = checkClaim(c.claim, [source]).status;
    byStatus[status] = (byStatus[status] ?? 0) + 1;
    const row = byClass.get(c.klass) ?? { klass: c.klass, total: 0, verified: 0, falseVerified: 0 };
    row.total += 1;
    if (status === 'verified') {
      verified += 1; row.verified += 1;
      if (c.supported) trueVerified += 1;
      else { falseVerified += 1; row.falseVerified += 1; }
    }
    byClass.set(c.klass, row);
  }
  const supported = cases.filter((c) => c.supported).length;
  const unsupported = cases.length - supported;
  return {
    total: cases.length, supported, unsupported, verified, trueVerified, falseVerified,
    citationRecall: supported ? trueVerified / supported : 0,
    citationPrecision: verified ? trueVerified / verified : 0,
    falseVerifiedRate: unsupported ? falseVerified / unsupported : 0,
    byClass: Array.from(byClass.values()), byStatus,
  };
}
