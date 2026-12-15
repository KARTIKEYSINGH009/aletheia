// 100-question search harness structure.
// Default: lists the set and exits without network or keys.
// Live run (uses configured server/BYO search env, costs quota):
//   SEARCH_HARNESS_LIVE=1 node --experimental-strip-types scripts/search-harness.mjs
const groups = {
  student: ['Why does liquid nitrogen boil at room temperature?', 'What is photosynthesis?', 'When was the Indian Constitution adopted?', 'What is the boiling point of water at sea level?', 'Who wrote the national anthem of India?', 'What is Newton second law?', 'How does a vaccine work?', 'What is the capital of Australia?', 'What causes seasons on Earth?', 'What is the speed of light?'],
  developer: ['Next.js app router server components official docs', 'React useEffect cleanup official documentation', 'Python list comprehension documentation', 'PostgreSQL index types official docs', 'TypeScript strict mode documentation', 'Node.js fetch API documentation', 'Docker compose healthcheck documentation', 'Git rebase interactive documentation', 'CSS grid template areas MDN', 'HTTP status 429 meaning RFC'],
  research: ['meta-analysis vaccine hospitalisation adults study', 'arxiv transformer attention paper', 'Crossref DOI citation metadata study', 'PubMed clinical trial diabetes treatment', 'research paper sleep memory consolidation', 'study air pollution Delhi percent', 'peer reviewed paper battery degradation', 'OpenAlex scholarly works API', 'clinical trial mortality treatment patients', 'systematic review exercise depression'],
  finance: ['SEC filing annual report revenue 10-K', 'company net income balance sheet filing', 'GAAP revenue recognition official', 'stock exchange trading hours official', 'RBI repo rate official notification', 'income tax slab India official', 'GST rate official notification India', 'SEBI circular official', 'annual report earnings per share filing', 'bank NPA ratio official report'],
  india: ['VIT Bhopal official website admissions', 'UPSC notification official 2026', 'PM scholarship scheme official eligibility', 'Delhi air pollution official report', 'India unemployment rate official survey', 'ISRO mission official update', 'Indian Railways official ticket rules', 'CBSE board exam official date sheet', 'NEET official notification eligibility', 'Aadhaar update official rules'],
  news: ['latest India weather official warning', 'current RBI governor official', 'latest space mission launch news', 'current prime minister of Canada', 'latest cricket match result India', 'current fuel price Delhi', 'latest university ranking India', 'current chief minister Madhya Pradesh', 'latest metro line opening Bhopal', 'current exchange rate rupee dollar'],
  health: ['WHO vaccine safety official guidance', 'CDC flu treatment official guidance', 'PubMed vitamin D deficiency study', 'clinical trial cancer therapy patients', 'disease symptoms official health guidance', 'hospitalisation rate adults study', 'mental health sleep research paper', 'antibiotic resistance WHO report', 'diabetes diagnosis criteria official', 'blood pressure guideline official'],
  official: ['government scheme eligibility official India', 'university admission official rules', 'court judgment official website India', 'ministry notification official PDF', 'election commission official voter rules', 'passport renewal official India rules', 'driving licence official rules India', 'land record official Madhya Pradesh', 'scholarship official last date', 'exam syllabus official university'],
  science: ['black hole event horizon research', 'quantum entanglement experiment paper', 'climate change temperature record study', 'ocean warming research paper', 'antibiotic discovery research', 'fusion energy experiment results', 'Mars mission official NASA update', 'earthquake magnitude scale official', 'volcano eruption monitoring official', 'biodiversity loss research study'],
  everyday: ['how to renew passport India', 'best time to visit Kerala weather', 'train from Gorakhpur to Bhopal', 'how to check scholarship status', 'electricity bill payment official', 'how to apply driving licence India', 'hostel rules VIT Bhopal', 'library opening hours university', 'bus route Bhopal airport', 'weather forecast Bhopal today'],
};
const questions = Object.entries(groups).flatMap(([group, qs]) => qs.map((q) => ({ group, q })));
console.log(`${questions.length} questions in ${Object.keys(groups).length} groups.`);
if (process.env.SEARCH_HARNESS_LIVE !== '1') {
  console.log('Dry run only. Set SEARCH_HARNESS_LIVE=1 for a live run; it uses configured search keys and quota.');
  process.exit(0);
}
const { searchAndVerifySourcesWithStatus } = await import('../src/lib/search.ts');
let found = 0;
const started = Date.now();
for (const [i, item] of questions.entries()) {
  const { sources, status } = await searchAndVerifySourcesWithStatus([item.q], undefined, { depth: 'quick' });
  if (sources.length > 0) found += 1;
  console.log(`${i + 1}/100 ${item.group} sources=${sources.length} provider=${status.provider} retries=${status.retries} cached=${status.cached}`);
}
console.log(`Found verified sources for ${found}/100 in ${Math.round((Date.now() - started) / 1000)}s.`);
