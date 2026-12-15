/**
 * Aletheia's spoken voice: pick the best cute female voice the
 * browser actually offers. No paid API, no server key: the Web
 * Speech API voice list is scored and the winner speaks.
 *
 * Scoring favours known natural female voices (Microsoft Aria and
 * Jenny neural voices first, then Google female, Zira, Samantha,
 * Karen, Moira and friends), penalises known male voices and
 * robotic engines, and prefers English. If no female voice exists
 * the caller falls back honestly to the browser default.
 */

export interface VoiceLike {
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
}

/** Known female voice names, best first. Score decays down the list. */
const FEMALE_VOICES: Array<[RegExp, number]> = [
  [/microsoft aria/i, 100],
  [/microsoft jenny/i, 98],
  [/microsoft michelle/i, 94],
  [/microsoft ana/i, 92],
  [/microsoft emma/i, 90],
  [/microsoft ava/i, 90],
  [/microsoft sonia/i, 92],
  [/microsoft libby/i, 90],
  [/google uk english female/i, 88],
  [/google us english/i, 84],
  [/microsoft zira/i, 82],
  [/samantha/i, 80],
  [/karen/i, 78],
  [/moira/i, 76],
  [/tessa/i, 74],
  [/fiona/i, 72],
  [/veena/i, 72],
  [/priya/i, 72],
  [/heera/i, 70],
  [/kalpana/i, 70],
  [/microsoft maisie/i, 76],
  [/microsoft neerja/i, 76],
  [/female/i, 60],
  [/\b(aria|jenny|zira|samantha|karen|moira|tessa|fiona|veena|priya|heera|sonia|libby|emma|ava|ana|michelle|allison|susan|catherine|joanna|salli|kendra|kimberly|amy|nicole|lucia|paulina)\b/i, 55],
];

/** Known male or robotic voices: never her voice. */
const MALE_OR_ROBOTIC =
  /\b(david|mark|george|ryan|brian|arthur|daniel|alex|fred|tom|james|john|mike|christopher|eric|guy|roger|steffan|prabhat|ravi|hemant|male|espeak|festival|mbrola|pico)\b/i;

export function scoreVoice(voice: VoiceLike): number {
  const name = voice.name || '';
  if (MALE_OR_ROBOTIC.test(name)) return -1000;
  let score = 0;
  for (const [pattern, points] of FEMALE_VOICES) {
    if (pattern.test(name)) {
      score = Math.max(score, points);
      break;
    }
  }
  if (score === 0) return -1000;
  const lang = (voice.lang || '').toLowerCase();
  if (lang.startsWith('en-in')) score += 6;
  else if (lang.startsWith('en-us')) score += 5;
  else if (lang.startsWith('en-gb')) score += 4;
  else if (lang.startsWith('en')) score += 3;
  else score -= 25;
  if (/natural|neural|online/i.test(name)) score += 8;
  if (voice.default) score += 1;
  return score;
}

export function isFemaleVoice(voice: VoiceLike): boolean {
  return scoreVoice(voice) > 0;
}

/** Female voices only, best first. Empty when the browser has none. */
export function rankFemaleVoices<T extends VoiceLike>(voices: T[]): T[] {
  return voices
    .map((voice) => ({ voice, score: scoreVoice(voice) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name))
    .map((entry) => entry.voice);
}

/**
 * The voice she speaks with: the saved choice when it still exists,
 * else the best female voice, else null (browser default, honest).
 */
export function pickVoice<T extends VoiceLike>(voices: T[], savedName?: string | null): T | null {
  if (savedName) {
    const saved = voices.find((v) => v.name === savedName);
    if (saved && isFemaleVoice(saved)) return saved;
  }
  return rankFemaleVoices(voices)[0] ?? null;
}

/** Mellow preset: warmer, lower and slower, smooth like late-evening jazz. Original tuning, not a copy of any other voice. */
export const VOICE_PRESET_NAME = 'Mellow';
export const VOICE_PITCH = 0.95;
export const VOICE_RATE = 0.92;

/**
 * Natural pauses: split into sentences so the engine breathes
 * between them instead of one robotic run-on. Each chunk is spoken
 * as its own utterance, queued in order.
 */
export function speechChunks(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) ?? [clean];
  return parts.map((p) => p.trim()).filter(Boolean);
}

export const VOICE_PREVIEW_LINE =
  "Hi, I am Aletheia. Take your time. Ask me anything, and I will check it gently, claim by claim.";
