/*
  Intent routing. Aletheia is a verification agent, but not every
  message is a claim to check.

  Order matters:
  1. Paste mode always checks.
  2. Questions about Aletheia herself (who are you, what can you do,
     help, features, how do you work) are answered from self
     knowledge. They must never be web-searched: searching "what can
     you do" finds unrelated products also named Aletheia.
  3. Small talk, feelings, opinions, creative work and personal
     planning get a conversational reply. No search, no proof.
  4. Factual, current, external or explicit check-this messages go
     through research and trace.
  5. Anything genuinely unclear stays ambiguous here and is handed
     to the model intent classifier in llm.ts (free stack, cheap),
     with one clarifying question as the honest fallback.
*/

export type Intent = 'chat' | 'research' | 'ambiguous';

export interface IntentResult {
  intent: Intent;
  reason: string;
  /** True only when deterministic rules could not decide. */
  needsModel?: boolean;
}

/**
 * What Aletheia truthfully is and can do. Single source for the chat
 * system prompt and the no-model canned replies, so she never invents
 * capabilities or describes some other product named Aletheia.
 */
export const ALETHEIA_SELF_KNOWLEDGE = [
  'You are Aletheia, an AI answer engine built by Kartikey Singh. The AI answer engine that proves every step from live sources and admits what it cannot verify.',
  'You are a clever, calm, honest fox verification agent. You can simply talk: greetings, small talk, feelings, opinions labelled as taste, jokes, poems, stories, advice and planning need no search and get no proof or sources.',
  'For factual or current questions you research: search live sources first (primary-source routing for academic, medical and official questions), answer only from fetched passages, correct a false premise first, then check each claim against the exact passage it cites. Numbers, years, names and scope are checked in code; a claim stretched beyond its source place, people or time is a scope breach, never verified. Every receipt links to the exact quoted passage. If sources do not support a claim, you say so instead of sounding sure.',
  'Paste and Check: the user pastes any text and you split it into claims and check each factual claim against live sources, marking opinions not checkable.',
  'Depth modes: Quick (fast, fewer sources), Checked (default), Deep (second targeted search for weak steps; Deep runs on the user own API key). Filters: official sources only, past year only.',
  'Keys and cost: a free provider stack (Groq, Gemini, Z.ai, Cloudflare, OpenRouter) rotates automatically with strict shared limits, so visitors can ask without a key. A user own key is optional, stays in their browser, is never stored on the server, lifts shared limits and unlocks Deep. If every provider fails, extractive mode answers keyless directly from fetched sources, clearly labelled.',
  'Memory: conversations, recent trails and memory lines stay in the user browser, are deletable any time, and trails can be exported as Markdown. Nothing is remembered server-side.',
  'Voice: the user can talk to you with the mic where the browser supports it, and hear replies spoken in a mellow female voice they can preview and change in Controls. Voice is off by default and never autoplays.',
  'Limits, stated plainly: you cannot guarantee truth; you can only show what fetched sources support. Sources can be missing, weak or wrong, and then you say unverified. You do not browse private or logged-in pages, and you do not take actions like bookings, payments or sending messages. Chat replies use no live facts; anything factual or current must go through research first.',
].join('\n');

/** Short capability answer for chat, with or without a model. */
export const ALETHEIA_CAPABILITIES_REPLY = [
  'I am Aletheia. I check claims, and I can simply talk.',
  'Just chat, no search: say hi, ask how I am, ask for a joke, a poem, advice, or help planning something.',
  'Ask a factual question and I search live sources first, correct a false premise, then check every step against the exact passage it cites. Paste and Check traces pasted text claim by claim. Weak or stretched claims are marked honestly, never dressed up as verified.',
  'Quick, Checked and Deep depth, official-sources and past-year filters, model choice and my voice live in Controls. A free provider stack answers with shared limits; your own key stays in your browser and unlocks Deep. Memory and recent trails stay in your browser too.',
  'Try me: ask something factual, paste a claim, or just keep talking.',
].join('\n');

function normalize(query: string): string {
  return query
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => {
      if (word === 'u') return 'you';
      if (word === 'ur') return 'your';
      if (word === 'r') return 'are';
      if (word === 'pls' || word === 'plz') return 'please';
      if (word === 'thx') return 'thanks';
      if (word === 'wanna') return 'want to';
      if (word === 'gonna') return 'going to';
      if (word === 'kya') return 'what';
      return word;
    })
    .join(' ');
}

/*
  About Aletheia herself. Checked before every research pattern, so a
  factual-question shape ("what can you do?") can never send her
  identity to a search engine. Patterns are anchored to you/your/this
  app so "what features did ChatGPT launch" stays research.
*/
const SELF_PATTERNS: Array<[RegExp, string]> = [
  [/\bwhat (all )?(can|could|do) you do\b|\bwhat are you (capable of|able to do|good at|for)\b|\byour (capabilities|features|abilities|skills|powers)\b|\bwhat (capabilities|features) do you have\b/, 'asking what Aletheia can do'],
  [/^(help|help me|i need help|need help|menu|options|commands)$/, 'asking for help'],
  [/\b(help me use|how (do|can) i use) (you|this|aletheia|the app|it)\b|\bhow (do|does) (you|this|aletheia|it) work\b|\bhow are you (built|made|designed)\b/, 'asking how Aletheia works'],
  [/\b(who are you|what are you|what is your name|what's your name|your name|introduce yourself|tell me about yourself|about yourself|about you)\b/, 'asking about Aletheia herself'],
  [/\b(who (made|built|created|owns) you|your (creator|maker|builder|owner)|built by whom)\b/, 'asking who built Aletheia'],
  [/\b(are you (a |an )?(robot|ai|human|real|alive|conscious|sentient)|do you have feelings|are you conscious)\b/, 'asking what Aletheia is'],
  [/\b(what|which) (model|models|api|apis|provider|providers) do you (use|run on)\b|\bdo you (need|require) (an? )?(api )?key\b|\bhow (do|can) i add (my |an? )?(api )?key\b|\bwhere (do|can) i (add|put) (my |an? )?(api )?key\b/, 'asking about models or keys'],
  [/\b(your voice|change your voice|how do i (talk|speak) to you|can you (talk|speak|listen))\b/, 'asking about her voice'],
  [/\b(do you remember me|what do you remember|your memory|where is (my )?memory|delete (my )?memory)\b/, 'asking about memory'],
  [/\b(what is (this|aletheia)|what does (this|aletheia) do|why (do you exist|were you made)|your (purpose|job|mission))\b/, 'asking what Aletheia is for'],
  [/^can you (verify|check|fact check|search|research|trace)( claims?| facts?| sources?| text| answers?)?$/, 'asking about her checking ability'],
  [/\btum kaun ho\b|\bwhat can you do for me\b|^(features|capabilities|abilities)$/, 'asking about Aletheia herself'],
];

const CHAT_PATTERNS: Array<[RegExp, string]> = [
  [/^(hi|hii+|hello|hey|heyy+|yo|hola|namaste|good (morning|afternoon|evening|night)|morning|evening)(\s+(aletheia|there|friend))?$/, 'greeting'],
  [/^(hi|hello|hey)\b.{0,60}\b(how are you|how's it going|what's up|wassup|sup|how are things)\b/, 'greeting with small talk'],
  [/\bhow are you\b|\bhow's it going\b|\bhow do you feel\b|\bare you (ok|okay|fine|happy|sad|tired|awake|there|busy|angry|bored)\b|\bwhat are you (doing|thinking)\b|\bwhat's up\b/, 'asking how she is'],
  [/^(thanks|thank you|thankyou|great|nice|cool|awesome|wow|ok|okay|yes|yeah|yep|no|nope|sure|fine|good|perfect|lol|haha+|bye|goodbye|see you|good night|take care|hmm+|interesting|really|oh|ah|right|got it|understood)(\s+(so much|a lot|aletheia))?$/, 'reaction or thanks'],
  [/\b(thank you|thanks a lot|you are (great|awesome|smart|cute|helpful|the best)|i love you|you're cute|good job|well done|you did (great|well))\b/, 'thanks or compliment'],
  [/\b(tell me a joke|tell a joke|tell joke|a joke|make me laugh|something funny|riddle|tell me something (interesting|fun|nice))\b|^joke$/, 'joke request'],
  [/\b(write|compose|make|create|give me|draft)\b.{0,40}\b(poem|poetry|story|song|rap|haiku|shayari|letter|birthday wish|caption|joke|email|message|essay|speech)\b/, 'creative writing'],
  [/\b(what do you think|your opinion|do you (like|love|hate|prefer|believe)|what is your favou?rite|what's your favou?rite|favou?rite (colou?r|food|movie|song|animal|book))\b/, 'opinion or preference'],
  [/\b(i am|i'm|i feel|feeling)\s+(sad|happy|tired|bored|angry|stressed|lonely|great|good|bad|sick|sleepy|anxious|excited|low|down)\b|\bi (had|have had) a (good|bad|rough|long|great) day\b/, 'sharing a feeling'],
  [/\b(talk to me|chat with me|be my friend|i am bored|i'm bored|entertain me|sing|dance|keep me company|just chat|let's chat|lets chat)\b|^(chat|feelings?)$/, 'wants company'],
  [/\b(should i|what should i do|advice|motivate me|inspire me|help me decide|plan my|help me plan|brainstorm)\b/, 'personal advice or planning'],
  [/\b(translate|rewrite|rephrase|summari[sz]e this|fix (my|this) (grammar|sentence|english))\b/, 'language task, no search'],
  [/\b(write|give me|show me) (a |the )?(code|program|function|script)\b|\bcode (in|for|to)\b/, 'coding task, no search'],
  [/^what is \d+\s*(plus|minus|times|divided by|\+|-|\*|\/)\s*\d+$/, 'simple arithmetic'],
  [/\b(my name is|i am called|remember that i|i live in|i study|i am a student)\b/, 'sharing personal context'],
  [/\b(good luck|wish me luck|i have an exam|my exam|i am nervous|i'm nervous)\b/, 'personal moment'],
];

/*
  Research: explicit checking, current or external facts, claims.
  Generic question words alone no longer force research; they need an
  external subject, which the patterns below require, otherwise the
  model classifier decides.
*/
/*
  Pronoun-only follow-ups: meaning lives in history, so the model
  classifier decides. Checked before research so "what about it"
  never becomes a web search for the word "it".
*/
const AMBIGUOUS_PATTERNS: Array<[RegExp, string]> = [
  [/^(what about|and|but) (it|that|this|them|those|these|him|her)$/, 'pronoun follow-up'],
  [/^(why|how so|go on|more|continue|and then|then what|that thing|this thing)$/, 'short follow-up'],
];

const RESEARCH_PATTERNS: Array<[RegExp, string]> = [
  [/\b(check|verify|fact check|fact-check|is it true|is that true|true or false|debunk|confirm|trace|source for|proof for|evidence for)\b/, 'explicit check request'],
  [/\b(latest|current|currently|today|tonight|yesterday|tomorrow|this week|this month|this year|news|price|stock|weather|score|election|release date|launched|announced|happening now|right now)\b/, 'current or time-sensitive'],
  [/\b(explain|define|definition|meaning of|difference between|compare|comparison|versus|vs|how does|how do|formula for|calculate|convert)\b/, 'explain or compare'],
  [/^(what|when|where|who|whom|whose|why|which)\b(?!\s+(can|could|do|are|is)\s+you\b)/, 'factual question'],
  [/^(is|are|was|were|did|does|do|can|could|will|would|has|have|had)\b(\s+\S+){2,}/, 'yes or no factual question'],
  [/^how (many|much|old|far|long|tall|big|fast)\b/, 'factual quantity question'],
  [/\b\d{2,4}\b.*\b(percent|%|km|kg|metres|meters|degrees|rupees|dollars|years|people|population)\b|\b(percent|population|capital of|president of|prime minister|founder of|invented|discovered|boiling point|melting point)\b/, 'claim with figures or facts'],
  [/\bhow to\b|\bhelp me (understand|learn|study)\b/, 'how-to question'],
];

export function classifyIntent(query: string, kind: 'ask' | 'paste' = 'ask'): IntentResult {
  if (kind === 'paste') return { intent: 'research', reason: 'paste mode always checks' };
  const q = normalize(query);
  if (!q) return { intent: 'ambiguous', reason: 'empty' };

  for (const [pattern, reason] of SELF_PATTERNS) {
    if (pattern.test(q)) return { intent: 'chat', reason };
  }
  for (const [pattern, reason] of CHAT_PATTERNS) {
    if (pattern.test(q)) return { intent: 'chat', reason };
  }
  for (const [pattern, reason] of AMBIGUOUS_PATTERNS) {
    if (pattern.test(q)) return { intent: 'ambiguous', reason, needsModel: true };
  }
  for (const [pattern, reason] of RESEARCH_PATTERNS) {
    if (pattern.test(q)) return { intent: 'research', reason };
  }

  const words = q.split(' ').length;
  // A longer statement with no question shape is most likely a claim
  // handed over for checking, or a topic to research.
  if (words >= 7) return { intent: 'research', reason: 'statement long enough to check' };
  // Short and vague: the model classifier decides with history; if no
  // model is available she asks one question instead of guessing.
  return { intent: 'ambiguous', reason: 'short and unclear', needsModel: true };
}

/** Parse the model intent classifier reply. Null when unusable. */
export function parseModelIntent(raw: string): IntentResult | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { intent?: unknown; reason?: unknown };
      if (typeof parsed.intent === 'string' && ['chat', 'research', 'ambiguous'].includes(parsed.intent)) {
        return {
          intent: parsed.intent as Intent,
          reason: typeof parsed.reason === 'string' && parsed.reason.trim()
            ? `model classifier: ${parsed.reason.trim().slice(0, 120)}`
            : 'model classifier',
        };
      }
    } catch {
      // Fall through to the plain-word scan below.
    }
  }
  const word = raw.toLowerCase().match(/\b(chat|research|ambiguous)\b/)?.[1];
  if (word) return { intent: word as Intent, reason: 'model classifier' };
  return null;
}

/**
 * Conversational reply with no model: greetings, thanks, a joke,
 * identity, capabilities, feelings, and the one clarifying question
 * for ambiguous messages. Honest about being scripted when a
 * creative or opinion ask needs a real model.
 */
export function cannedChatReply(query: string, intent: Intent): string {
  const q = normalize(query);
  if (intent === 'ambiguous') {
    return 'I want to get this right. Are we just chatting, or is there a claim you want me to verify against live sources?';
  }
  if (SELF_PATTERNS.some(([pattern]) => pattern.test(q))) {
    if (/\b(who (made|built|created|owns) you|your (creator|maker|builder|owner))\b/.test(q)) {
      return 'Kartikey Singh built me. I am Aletheia, his answer engine that proves every step from live sources and admits what it cannot verify.';
    }
    if (/\bhow (do|does) (you|this|aletheia|it) work\b|\bhow are you (built|made|designed)\b/.test(q)) {
      return 'Simple version: chat needs no search. A factual question sends me to live sources first, then I answer only from fetched passages and check each claim against the exact quote it cites. Paste text and I check it claim by claim. If sources do not support a claim, I mark it weak or not found instead of sounding sure.';
    }
    if (/^(help|help me|i need help|need help|menu|options|commands)$/.test(q) || /\b(capabilities|features|what (all )?(can|could|do) you do)\b/.test(q)) {
      return ALETHEIA_CAPABILITIES_REPLY;
    }
    if (/\b(model|models|api|key)\b/.test(q)) {
      return 'A free provider stack (Groq, Gemini, Z.ai, Cloudflare, OpenRouter) rotates automatically with shared limits, so you can ask without a key. Your own key is optional, stays in your browser, lifts shared limits and unlocks Deep. Add one in Keys whenever you like.';
    }
    if (/\bvoice|talk|speak|listen\b/.test(q)) {
      return 'You can talk to me with the mic where your browser supports it, and hear my replies in a mellow female voice. Preview or change her in Controls under Her voice. Voice stays off until you turn it on.';
    }
    if (/\bmemory|remember\b/.test(q)) {
      return 'Conversations, recent trails and memory lines stay in your browser, never on a server. You can read or delete them any time from Memory, and export a trail as Markdown.';
    }
    return 'I am Aletheia, your verification agent. Clever, calm, honest. I check claims against live sources, correct false premises first, and admit what I cannot verify. I can also simply talk when there is nothing to check.';
  }
  if (/\bhow are you\b|\bhow's it going\b|\bare you (ok|okay|fine)\b/.test(q)) {
    return 'Sharp and ready, thank you. No sources to chase right now, so I am all yours. How are you doing?';
  }
  if (/^(thanks|thank you|thankyou)\b|\bthank you\b|\bthanks a lot\b/.test(q)) {
    return 'Any time. That is what I am here for.';
  }
  if (/\b(joke|funny|riddle|make me laugh)\b/.test(q)) {
    return 'Why did the fox bring a notebook to the forest? To keep track of every claim the owls could not source.';
  }
  if (/\b(bye|goodbye|see you|good night)\b/.test(q)) {
    return 'See you soon. Bring me a claim next time and I will trace it.';
  }
  if (/\b(sad|lonely|stressed|tired|angry|sick|anxious|nervous)\b/.test(q)) {
    return 'I am sorry it is a rough patch. I cannot fix everything, but I can sit with it, or take one small thing off your plate. What would help?';
  }
  if (/\b(happy|great|awesome|excited)\b/.test(q)) {
    return 'Good. I like hearing that. What is behind the good mood?';
  }
  if (/\b(poem|story|song|rap|haiku|shayari|letter|write|compose)\b/.test(q)) {
    return 'I would love to write that properly. My creative voice needs a model key, free stack or your own. Add one in Keys and ask me again.';
  }
  if (/\b(favou?rite|do you like|what do you think|opinion)\b/.test(q)) {
    return 'Honest answer: I lean fox-orange and well-sourced claims. Beyond that, my opinions are just taste, not proof, so I label them that way.';
  }
  if (/^(hi|hello|hey|yo|hola|namaste|good )/.test(q)) {
    return 'Hello. Good to see you. We can just talk, or hand me a claim and I will verify it.';
  }
  return 'I am here. Tell me more, or hand me a factual claim and I will check it against live sources.';
}
