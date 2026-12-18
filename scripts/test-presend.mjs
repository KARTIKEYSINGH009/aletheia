import assert from 'node:assert/strict';
import { splitDraftClaims, riskOrderedClaims, buildCleanedDraft, verdictCounts } from '../src/lib/presend.ts';
let n=0; const ok=(name,c)=>{assert.ok(c,name);console.log('ok -',name);n++};
ok('split', splitDraftClaims('One claim here. Second claim is longer! Short.').length===2);
const claims=[
 {verdict:'SUPPORTED',claim_text:'Good line holds.',support_ceiling_rewrite:null,input_span:{text:'Good line holds.'}},
 {verdict:'PARTIAL_OVERCLAIM',claim_text:'Market grew 40% everywhere.',support_ceiling_rewrite:'In the Delhi survey, 40% reported saving time.',input_span:{text:'Market grew 40% everywhere.'}},
 {verdict:'REFUTED',claim_text:'Einstein won for relativity.',support_ceiling_rewrite:'Einstein won for the photoelectric effect.',input_span:{text:'Einstein won for relativity.'}},
 {verdict:'UNVERIFIABLE',claim_text:'Every customer saves money.',support_ceiling_rewrite:null,input_span:{text:'Every customer saves money.'}},
];
ok('risk order', riskOrderedClaims(claims).map(c=>c.verdict).join(',')==='REFUTED,UNVERIFIABLE,PARTIAL_OVERCLAIM,SUPPORTED');
const cleaned=buildCleanedDraft('Good line holds. Market grew 40% everywhere. Einstein won for relativity. Every customer saves money.',claims);
ok('cleaned swaps broken', cleaned.includes('photoelectric')&&cleaned.includes('Delhi survey'));
ok('cleaned drops unverifiable, no instruction text', !cleaned.includes('Every customer saves money')&&!cleaned.includes('Remove this line'));
ok('cleaned keeps supported', cleaned.startsWith('Good line holds.'));
const dupClaims=[
 {verdict:'PARTIAL_OVERCLAIM',claim_text:'Our market grew 40% last year.',support_ceiling_rewrite:'In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.',input_span:{text:'Our market grew 40% last year.'}},
 {verdict:'SUPPORTED',claim_text:'In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.',support_ceiling_rewrite:null,input_span:{text:'In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.'}},
];
const deduped=buildCleanedDraft('Our market grew 40% last year. In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.',dupClaims);
ok('cleaned never repeats safer line', deduped==='In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.');
ok('counts', verdictCounts(claims).supported===1&&verdictCounts(claims).refuted===1);
console.log(`${n} presend tests passed`);
