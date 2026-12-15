/*
  Intent routing. Aletheia is a verification agent, but not every
  message is a claim to check. Greetings, small talk, opinions and
  creative asks get a conversational reply with no web search, no
  proof and no sources. Factual, current or check-this questions go
  through research and trace. Paste mode always checks. Ambiguous
  messages get one clarifying question with an offer to verify,
  never a silent research run on a guess.
*/

export type Intent = 'chat' | 'research' | 'ambiguous';

export interface IntentResult {
  intent: Intent;
  reason: string;
}

function normalize(query: string): string {
  return query
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CHAT_PATTERNS: Array<[RegExp, string]> = [
  [/^(hi|hii+|hello|hey|heyy+|yo|hola|namaste|good (morning|afternoon|evening|night)|morning|evening)(\s+(aletheia|there|friend))?$/, 'greeting'],
  [/^(hi|hello|hey)\b.{0,40}\b(how are you|how's it going|what's up|wassup|sup)\b/, 'greeting with small talk'],
  [/\bhow are you\b|\bhow's it going\b|\bhow do you feel\b|\bare you (ok|okay|fine|happy|sad|tired|awake|there)\b/, 'asking how she is'],
  [/^(thanks|thank you|thankyou|thx|great|nice|cool|awesome|wow|ok|okay|yes|yeah|yep|no|nope|sure|fine|good|perfect|lol|haha+|bye|goodbye|see you|good night|take care)(\s+(so much|a lot|aletheia))?$/, 'reaction or thanks'],
  [/\b(thank you|thanks a lot|you are (great|awesome|smart|cute|helpful|the best)|i love you|you're cute|good job|well done)\b/, 'thanks or compliment'],
  [/\b(who are you|what is your name|what's your name|your name|are you (a )?(robot|ai|human|real|alive)|do you have feelings|are you conscious)\b/, 'asking about Aletheia herself'],
  [/\b(tell me a joke|a joke|make me laugh|something funny|riddle)\b/, 'joke request'],
  [/\b(write|compose|make|create|give me)\b.{0,30}\b(poem|poetry|story|song|rap|haiku|shayari|letter|birthday wish|caption|joke)\b/, 'creative writing'],
  [/\b(what do you think|your opinion|do you (like|love|hate|prefer|believe)|what is your favou?rite|what's your favou?rite|favou?rite (colou?r|food|movie|song|animal|book))\b/, 'opinion or preference'],
  [/\b(i am|i'm|i feel|feeling)\s+(sad|happy|tired|bored|angry|stressed|lonely|great|good|bad|sick|sleepy)\b/, 'sharing a feeling'],
  [/\b(talk to me|chat with me|be my friend|i am bored|i'm bored|entertain me|sing|dance)\b/, 'wants company'],
  [/\b(should i|what should i do|advice|motivate me|inspire me)\b/, 'personal advice, conversational'],
];

const RESEARCH_PATTERNS: Array<[RegExp, string]> = [
  [/\b(check|verify|fact check|is it true|is that true|true or false|debunk|confirm)\b/, 'explicit check request'],
  [/\b(latest|current|currently|today|tonight|yesterday|tomorrow|this week|this year|news|price|stock|weather|score|result|election|release date|launched|announced)\b/, 'current or time-sensitive'],
  [/^(what|when|where|who|whom|whose|why|how|which)\b/, 'factual question word'],
  [/^(is|are|was|were|did|does|do|can|could|will|would|has|have|had)\b(\s+\S+){2,}/, 'yes or no factual question'],
  [/\b(explain|define|definition|meaning of|difference between|compare|comparison|versus|vs|how does|how do|how to|steps to|formula|calculate|convert)\b/, 'explain or compare'],
  [/\b\d{2,4}\b.*\b(percent|%|km|kg|metres|meters|degrees|rupees|dollars|years|people|population)\b|\b(percent|population|capital of|president of|prime minister|founder of|invented|discovered|boiling point|melting point)\b/, 'claim with figures or facts'],
];

export function classifyIntent(query: string, kind: 'ask' | 'paste' = 'ask'): IntentResult {
  if (kind === 'paste') return { intent: 'research', reason: 'paste mode always checks' };
  const q = normalize(query);
  if (!q) return { intent: 'ambiguous', reason: 'empty' };

  for (const [pattern, reason] of CHAT_PATTERNS) {
    if (pattern.test(q)) return { intent: 'chat', reason };
  }
  for (const [pattern, reason] of RESEARCH_PATTERNS) {
    if (pattern.test(q)) return { intent: 'research', reason };
  }

  const words = q.split(' ').length;
  // A longer statement with no question shape is most likely a claim
  // handed over for checking, or a topic to research.
  if (words >= 7) return { intent: 'research', reason: 'statement long enough to check' };
  // Short and vague: ask one question instead of guessing.
  return { intent: 'ambiguous', reason: 'short and unclear' };
}

/**
 * Conversational reply with no model: greetings, thanks, a joke,
 * identity, feelings, and the one clarifying question for ambiguous
 * messages. Honest about being scripted when a creative or opinion
 * ask needs a real model.
 */
export function cannedChatReply(query: string, intent: Intent): string {
  const q = normalize(query);
  if (intent === 'ambiguous') {
    return 'I want to get this right. Are we just chatting, or is there a claim you want me to verify against live sources?';
  }
  if (/\bhow are you\b|\bhow's it going\b|\bare you (ok|okay|fine)\b/.test(q)) {
    return 'Sharp and ready, thank you. No sources to chase right now, so I am all yours. How are you doing?';
  }
  if (/^(thanks|thank you|thankyou|thx)\b|\bthank you\b|\bthanks a lot\b/.test(q)) {
    return 'Any time. That is what I am here for.';
  }
  if (/\b(joke|funny|riddle|make me laugh)\b/.test(q)) {
    return 'Why did the fox bring a notebook to the forest? To keep track of every claim the owls could not source.';
  }
  if (/\b(who are you|your name|are you (a )?(robot|ai|human|real|alive))\b/.test(q)) {
    return 'I am Aletheia, your verification agent. Clever, calm, honest. I check claims against live sources, and I can simply talk when there is nothing to check.';
  }
  if (/\b(bye|goodbye|see you|good night)\b/.test(q)) {
    return 'See you soon. Bring me a claim next time and I will trace it.';
  }
  if (/\b(sad|lonely|stressed|tired|angry|sick)\b/.test(q)) {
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
