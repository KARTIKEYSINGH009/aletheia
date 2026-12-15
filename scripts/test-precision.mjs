// Precision MVP adversarial tests. No network.
// Run: node --experimental-strip-types scripts/test-precision.mjs
import assert from 'node:assert/strict';
import {
  buildDisconfirmQueries,
  buildVerificationReport,
  extractProtectedSlots,
  extractScopeEnvelope,
  resolveVerdict,
  sha256Hex,
  validateVerificationReport,
} from '../src/lib/precision.ts';
import {
  parseCrossrefProvenance,
  parseOpenAlexProvenance,
} from '../src/lib/precisionProvenance.ts';

let passed = 0;
function ok(name, condition, detail = '') {
  assert.ok(condition, `${name}${detail ? `: ${detail}` : ''}`);
  console.log(`ok - ${name}`);
  passed += 1;
}

const NOW = new Date('2026-12-16T00:00:00Z');
let sourceIndex = 0;
function src(excerpt, options = {}) {
  sourceIndex += 1;
  const domain = options.domain ?? 'sec.gov';
  return {
    index: options.index ?? sourceIndex,
    url: options.url ?? `https://${domain}/record-${sourceIndex}`,
    domain,
    title: options.title ?? 'Primary record',
    snippet: options.snippet ?? excerpt,
    excerpt,
    kind: options.kind ?? 'Primary',
    provider: options.provider ?? 'test',
    ...(options.rootArtifactId ? { rootArtifactId: options.rootArtifactId } : {}),
    ...(options.supersedingEvent ? { supersedingEvent: options.supersedingEvent } : {}),
    ...(options.paywalled ? { paywalled: true } : {}),
  };
}
function report(claim, sources, options = {}) {
  const cited = sources.map((s) => s.index);
  return buildVerificationReport(claim, [{
    text: claim,
    checkable: options.checkable ?? true,
    citations: cited,
    ...(options.entailment ? { entailment: options.entailment } : {}),
    ...(options.ceilingCandidate ? { ceilingCandidate: options.ceilingCandidate } : {}),
  }], sources, { now: NOW, provenanceByKey: options.provenanceByKey }).claims[0];
}
const model = (support, contradict = 0.05) => ({
  model_id: 'groq:test-free-model',
  calibrated_support_prob: support,
  calibrated_contradict_prob: contradict,
  method: 'free-model-estimate-shrink-0.8-unvalidated',
});
const codes = (claim) => claim.gate_results.map((g) => g.code);

// Hash and schema
ok('sha256 abc vector', sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
{
  const full = buildVerificationReport('Operating margins rose 5% in Q3 2025.', [{
    text: 'Operating margins rose 5% in Q3 2025.', checkable: true, citations: [1],
  }], [src('Operating margin expanded 500 bps year-over-year in Q3 2025.', { index: 1 })], { now: NOW });
  ok('report schema validates', validateVerificationReport(full).length === 0, validateVerificationReport(full).join(','));
  ok('input hash present', /^[a-f0-9]{64}$/.test(full.input_sha256));
}

// Margin payload example
{
  const claim = report('Operating margins rose 5% in Q3 2025.', [
    src('Operating margin expanded 500 bps year-over-year in Q3 2025.'),
  ]);
  ok('margin partial overclaim', claim.verdict === 'PARTIAL_OVERCLAIM', claim.verdict);
  ok('margin unit semantic veto', codes(claim).includes('UNIT_SEMANTIC_MISMATCH'));
  ok('margin unsupported span exact', claim.unsupported_spans[0]?.text === '5%' && claim.unsupported_spans[0]?.start === 23);
  ok('margin ceiling bps and pp', /500 basis points \(5 percentage points\)/.test(claim.support_ceiling_rewrite ?? ''), claim.support_ceiling_rewrite);
  ok('margin ceiling rechecked no veto', claim.support_ceiling_recheck?.veto_codes.length === 0);
  ok('margin quote byte verified', claim.anchors[0].byte_verified && claim.anchors[0].char_end > claim.anchors[0].char_start);
  ok('margin text fragment', claim.anchors[0].text_fragment_url?.includes('#:~:text='));
  ok('margin hash scope honest', claim.anchors[0].hash_scope === 'fetched_excerpt_normalized');
  ok('margin IEC primary', claim.independent_primary_count === 1 && claim.independent_evidence_count === 1);
}

// EU all / carve-out
{
  const claim = report('The EU AI Act bans all facial recognition in public spaces starting in 2025.', [
    src('From 2 February 2025, the EU AI Act prohibits real-time remote biometric identification in publicly accessible spaces for law enforcement, subject to narrow statutory exceptions.', {
      domain: 'eur-lex.europa.eu', kind: 'Official',
    }),
  ]);
  ok('EU all partial', claim.verdict === 'PARTIAL_OVERCLAIM');
  ok('EU quantifier inflation', codes(claim).includes('QUANTIFIER_INFLATION'));
  ok('EU all span struck', claim.unsupported_spans.some((s) => s.text === 'all'));
  ok('EU ceiling keeps exceptions', /subject to narrow law-enforcement exceptions/.test(claim.support_ceiling_rewrite ?? ''));
  ok('EU ceiling rechecked', claim.support_ceiling_recheck?.veto_codes.length === 0);
}

// Retraction in fetched text and provenance parsers
{
  const claim = report('Lesne et al. proved oligomers drive memory loss.', [
    src('The paper reported oligomers drive memory loss. Retraction notice: this article was retracted in 2024.', {
      domain: 'doi.org', url: 'https://doi.org/10.1038/nature04533',
    }),
  ]);
  ok('retracted claim refuted', claim.verdict === 'REFUTED');
  ok('retraction superseded gate', codes(claim).includes('SUPERSEDED_PRIMARY'));
  ok('retraction anchor event', claim.anchors[0].superseding_event?.event_type === 'RETRACTED');
}
{
  const event = parseCrossrefProvenance({
    message: { 'updated-by': [{ DOI: '10.1038/retraction', type: 'retraction', updated: { 'date-time': '2024-06-24T00:00:00Z' } }] },
  }, '10.1038/nature04533');
  ok('Crossref updated-by retraction', event?.event_type === 'RETRACTED' && event.event_date === '2024-06-24');
  const concern = parseCrossrefProvenance({
    message: { 'updated-by': [{ DOI: '10.1/concern', type: 'expression-of-concern' }] },
  }, '10.1/paper');
  ok('Crossref expression concern', concern?.event_type === 'EXPRESSION_OF_CONCERN');
  const openAlex = parseOpenAlexProvenance({ is_retracted: true, id: 'https://openalex.org/W1', publication_date: '2006-03-16' }, '10.1/paper');
  ok('OpenAlex is_retracted', openAlex?.event_type === 'RETRACTED' && openAlex.source === 'OpenAlex');
  ok('OpenAlex not retracted null', parseOpenAlexProvenance({ is_retracted: false }, '10.1/paper') === null);
}

// Protected values
const protectedCases = [
  ['pp claim vs percent source', 'Margins rose 5 percentage points in 2025.', 'Margins rose 5% in 2025.', 'UNIT_SEMANTIC_MISMATCH'],
  ['percent claim vs pp source', 'Margins rose 5% in 2025.', 'Margins rose 5 percentage points in 2025.', 'UNIT_SEMANTIC_MISMATCH'],
  ['up to stripped', 'Battery lasts 20 hours.', 'Battery lasts up to 20 hours in lab tests.', 'QUALIFIER_STRIPPED'],
  ['at least stripped', 'The fund raised $5 million.', 'The fund raised at least $5 million.', 'QUALIFIER_STRIPPED'],
  ['median to average', 'Average income was $50,000 in 2025.', 'Median income was $50,000 in 2025.', 'QUALIFIER_STRIPPED'],
  ['mean to median', 'Median income was $50,000 in 2025.', 'Mean income was $50,000 in 2025.', 'QUALIFIER_STRIPPED'],
  ['currency scale flip', 'Revenue was $420 million in 2025.', 'Revenue was $420 thousand in 2025.', 'UNIT_SEMANTIC_MISMATCH'],
  ['unit flip kg litres', 'The tank holds 50 kg of fuel.', 'The tank holds 50 litres of fuel.', 'UNIT_SEMANTIC_MISMATCH'],
  ['date drift', 'The treaty was signed in 1947.', 'The treaty was signed in 1951.', 'DATE_DRIFT'],
  ['quarter drift', 'Revenue rose in Q3 2025.', 'Revenue rose in Q2 2025.', 'DATE_DRIFT'],
];
for (const [name, claimText, evidence, code] of protectedCases) {
  const claim = report(claimText, [src(evidence)]);
  ok(name, codes(claim).includes(code), codes(claim).join(','));
}
{
  const claim = report('Revenue was $1.2 billion in 2025.', [src('Revenue was $1,200 million in 2025.')], { entailment: model(0.92) });
  ok('currency scale equivalence passes', !codes(claim).includes('NUMERIC_MISMATCH'));
  ok('supported with primary and model estimate', claim.verdict === 'SUPPORTED', claim.verdict);
}
{
  const claim = report('The route is 10 km long.', [src('The route is 6.2137 miles long.')], { entailment: model(0.9) });
  ok('km mile conversion passes', claim.gate_results.find((g) => g.gate_id === 'PROTECTED_VALUE')?.status === 'PASS');
}
{
  const claim = report('Water boils at 100 celsius at sea level.', [src('Water boils at 212 fahrenheit at sea level.')], { entailment: model(0.9) });
  ok('celsius fahrenheit conversion passes', claim.gate_results.find((g) => g.gate_id === 'PROTECTED_VALUE')?.status === 'PASS');
}
ok('protected slots include percent', extractProtectedSlots('Margins rose 5% in Q3 2025.').some((s) => s.slot_type === 'PERCENT_RELATIVE'));
ok('protected slots include bps', extractProtectedSlots('Margins expanded 500 bps.').some((s) => s.slot_type === 'PERCENTAGE_POINTS_OR_BPS' && s.normalized_value === 5));
ok('protected slots include quantifier', extractProtectedSlots('All users agreed.').some((s) => s.slot_type === 'QUANTIFIER'));
ok('protected slots include negation', extractProtectedSlots('It is not banned.').some((s) => s.slot_type === 'NEGATION'));

// Polarity, quantifier, causal
const polarityCases = [
  ['most to all', 'All patients recovered.', 'Most patients recovered.', 'QUANTIFIER_INFLATION'],
  ['some to every', 'Every student passed.', 'Some students passed.', 'QUANTIFIER_INFLATION'],
  ['carveout dropped', 'Non-competes are illegal.', 'Non-competes are illegal except in narrow executive contracts.', 'OMITTED_CARVEOUT'],
  ['correlation to proves', 'Coffee proves longer life.', 'Coffee is associated with longer life in an observational study.', 'EPISTEMIC_OVERCLAIM'],
  ['association to causes', 'The drug causes recovery.', 'The drug may be linked to recovery.', 'EPISTEMIC_OVERCLAIM'],
  ['negation dropped', 'The treatment is effective.', 'The treatment is not effective in the trial.', 'NEGATION_FLIP'],
  ['negation invented', 'The treatment is not effective.', 'The treatment is effective in the trial.', 'NEGATION_FLIP'],
];
for (const [name, claimText, evidence, code] of polarityCases) {
  const claim = report(claimText, [src(evidence, { domain: 'pubmed.ncbi.nlm.nih.gov' })]);
  ok(name, codes(claim).includes(code), codes(claim).join(','));
}

// Scope envelope
const scopeCases = [
  ['Delhi widened India', 'Air pollution in India rose by 20 percent last year.', 'Air pollution in Delhi, India rose by 20 percent last year.'],
  ['children vs adults', 'The treatment cuts falls by 30 percent in children.', 'In adults over 65, the treatment cut falls by 30 percent.'],
  ['nationwide vs states', 'Non-compete agreements are illegal nationwide in the United States.', 'Non-compete bans apply in California, Minnesota, Oklahoma and North Dakota.'],
  ['animal to human', 'The drug improves memory in patients.', 'The drug improves memory in mice in an animal study.'],
  ['proposed to in force', 'The rule is illegal to ignore and applies now.', 'The proposed rule would apply if enacted.'],
  ['preprint to peer reviewed', 'The peer-reviewed study proves the effect.', 'The preprint reports the effect.'],
  ['stale current', 'The city population is 2 million people.', 'In 2020, the city population was 2 million people.'],
];
for (const [name, claimText, evidence] of scopeCases) {
  const claim = report(claimText, [src(evidence, { domain: 'example.gov', kind: 'Official' })]);
  ok(name, codes(claim).includes('SCOPE_BREACH') || codes(claim).includes('EPISTEMIC_OVERCLAIM'), codes(claim).join(','));
}
{
  const scope = extractScopeEnvelope('In California, among adults over 65, the proposed rule applies between 2024 and 2026 if income is low.');
  ok('scope jurisdiction', scope.jurisdiction_iso === 'US-CA');
  ok('scope population', scope.population_cohort === 'adults over 65');
  ok('scope epistemic proposed', scope.epistemic_status === 'PROPOSED');
  ok('scope conditions preserved', scope.conditions.length > 0);
}

// Quote anchor, IEC, secondary, abstention
{
  const claim = report('The agency approved the drug in 2025.', [
    src('A short unrelated passage about parking permits and office hours.', {
      snippet: 'The agency approved the drug in 2025.',
      excerpt: 'A short unrelated passage about parking permits and office hours.',
    }),
  ]);
  // Snippet is not fetched excerpt. Best quote comes from excerpt, so anchor
  // verifies that quote, but entailment and overlap stay weak.
  ok('snippet does not become exact quote', !claim.anchors[0].exact_quote.includes('approved the drug'));
  ok('weak overlap not supported', claim.verdict !== 'SUPPORTED');
}
{
  const claim = report('Five outlets confirm productivity rose 55%.', [
    src('Productivity rose 55% in one controlled task.', { domain: 'news.example', kind: 'News', rootArtifactId: 'doi:10.1/study' }),
    src('Productivity rose 55% in one controlled task.', { domain: 'blog.example', kind: 'Secondary', rootArtifactId: 'doi:10.1/study' }),
    src('Productivity rose 55% in one controlled task.', { domain: 'wire.example', kind: 'News', rootArtifactId: 'doi:10.1/study' }),
  ], { entailment: model(0.95) });
  ok('IEC dedupes same root', claim.independent_evidence_count === 1);
  ok('secondary only abstains', claim.verdict === 'UNVERIFIABLE' && claim.abstention_reason === 'SECONDARY_ONLY');
  ok('secondary resolution names primary', /originating/.test(claim.resolution_action ?? ''));
}
{
  const claim = report('Internal hospital trials prove Model X reduces triage errors by 30%.', [
    src('Model X reduces triage errors by 30%, the vendor blog says.', { domain: 'vendor.example', kind: 'Secondary' }),
  ]);
  ok('private artifact abstention', claim.abstention_reason === 'PRIVATE_ARTIFACT');
  ok('private resolution upload', /Upload/.test(claim.resolution_action ?? ''));
}
{
  const claim = report('The journal paper found a 30% reduction.', [
    src('Subscribe to continue reading this article.', { domain: 'journal.example', kind: 'Secondary', paywalled: true, snippet: 'Subscribe to continue.' }),
  ]);
  ok('paywalled abstention', claim.abstention_reason === 'PAYWALLED_PRIMARY', claim.abstention_reason);
}
{
  const claim = report('This is the most beautiful policy ever.', [], { checkable: false });
  ok('opinion unverifiable', claim.verdict === 'UNVERIFIABLE' && claim.abstention_reason === 'NON_FACTUAL_JUDGMENT');
}
{
  const claim = report('The agency approved the drug in 2025.', []);
  ok('no source unverifiable', claim.verdict === 'UNVERIFIABLE' && claim.abstention_reason === 'NO_PRIMARY_FOUND');
}

// Conflicting primaries
{
  const claim = report('The treatment is effective for patients.', [
    src('The treatment is effective for patients in the trial.', { domain: 'pubmed.ncbi.nlm.nih.gov', rootArtifactId: 'doi:10.1/a' }),
    src('The treatment is not effective for patients in the trial.', { domain: 'nih.gov', kind: 'Official', rootArtifactId: 'doi:10.1/b' }),
  ], { entailment: model(0.9) });
  ok('conflicting primaries verdict', claim.verdict === 'CONFLICTING_PRIMARIES', claim.verdict);
  ok('conflicting IEC primary two', claim.independent_primary_count === 2);
}

// Verdict thresholds and veto supremacy
{
  const pass = [{ gate_id: 'QUOTE_ANCHOR', status: 'PASS', code: 'EXACT_MATCH', detail: '' }];
  ok('threshold support .85', resolveVerdict({ gates: pass, nliSupportProb: 0.85, nliContradictProb: 0.1, iecPrimary: 1, hasConflictBetweenPrimaries: false }).verdict === 'SUPPORTED');
  ok('threshold support .849 abstains', resolveVerdict({ gates: pass, nliSupportProb: 0.849, nliContradictProb: 0.1, iecPrimary: 1, hasConflictBetweenPrimaries: false }).verdict === 'UNVERIFIABLE');
  ok('threshold contradict .80', resolveVerdict({ gates: pass, nliSupportProb: 0.1, nliContradictProb: 0.8, iecPrimary: 1, hasConflictBetweenPrimaries: false }).verdict === 'REFUTED');
  const veto = [{ gate_id: 'PROTECTED_VALUE', status: 'VETO', code: 'UNIT_SEMANTIC_MISMATCH', detail: '' }];
  ok('model cannot override veto', resolveVerdict({ gates: veto, nliSupportProb: 0.99, nliContradictProb: 0.01, iecPrimary: 1, hasConflictBetweenPrimaries: false }).verdict === 'PARTIAL_OVERCLAIM');
  ok('secondary cannot support', resolveVerdict({ gates: pass, nliSupportProb: 0.99, nliContradictProb: 0.01, iecPrimary: 0, hasConflictBetweenPrimaries: false }).verdict === 'UNVERIFIABLE');
}

// Exact quote supported without model, paraphrase capped
{
  const exact = report('Operating margin expanded 500 bps year-over-year in Q3 2025.', [
    src('Operating margin expanded 500 bps year-over-year in Q3 2025.'),
  ]);
  ok('exact quote supported deterministic', exact.verdict === 'SUPPORTED' && exact.nli_scores.method === 'deterministic-exact-quote');
  const paraphrase = report('Margins improved by five percentage points in Q3 2025.', [
    src('Operating margin expanded 500 bps year-over-year in Q3 2025.'),
  ]);
  ok('paraphrase without model capped', paraphrase.nli_scores.calibrated_support_prob <= 0.84 && paraphrase.verdict !== 'SUPPORTED');
  ok('entailment label not DeBERTa', !/deberta/i.test(paraphrase.nli_scores.model_id));
}

// Ceiling candidate recheck rejects bad model rewrite
{
  const claim = report('Operating margins rose 5% in Q3 2025.', [
    src('Operating margin expanded 500 bps year-over-year in Q3 2025.'),
  ], { ceilingCandidate: 'Operating margins rose 50% in Q3 2025.' });
  ok('bad model ceiling rejected, deterministic used', /500 basis points/.test(claim.support_ceiling_rewrite ?? ''));
}

// Disconfirm queries
{
  const finance = buildDisconfirmQueries('Operating margins rose 5% in Q3 2025.');
  ok('disconfirm finance restatement', finance.some((q) => /restated|10-K\/A/.test(q)));
  const science = buildDisconfirmQueries('The study found the drug works.');
  ok('disconfirm science retraction', science.some((q) => /retracted|replication/.test(q)));
  const law = buildDisconfirmQueries('The law bans all facial recognition.');
  ok('disconfirm law vacated', law.some((q) => /vacated|repealed/.test(q)));
  ok('disconfirm three tracks', finance.length === 3 && science.length === 3 && law.length === 3);
}

// Input spans across a document
{
  const original = 'First claim is here. Operating margins rose 5% in Q3 2025. Last claim follows.';
  const full = buildVerificationReport(original, [
    { text: 'First claim is here.', checkable: true, citations: [] },
    { text: 'Operating margins rose 5% in Q3 2025.', checkable: true, citations: [1] },
  ], [src('Operating margin expanded 500 bps year-over-year in Q3 2025.', { index: 1 })], { now: NOW });
  ok('input span offset', full.claims[1].input_span.start === original.indexOf('Operating'));
  ok('input span text', full.claims[1].input_span.text === 'Operating margins rose 5% in Q3 2025.');
}

console.log(`\n${passed} precision tests passed.`);
