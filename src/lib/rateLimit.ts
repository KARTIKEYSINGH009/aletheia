/**
 * Protection for the owner's server free provider stack.
 * In-memory counters: per server instance, resets on redeploy/cold start.
 * Honest limit, not a billing guarantee. Env configurable:
 *  SERVER_KEY_RATE_PER_MINUTE  per IP, default 6
 *  SERVER_KEY_DAILY_PER_IP     default 40
 *  SERVER_KEY_DAILY_TOTAL      default 400
 *  SERVER_KEY_MAX_ASK_CHARS    default 1000
 *  SERVER_KEY_MAX_PASTE_CHARS  default 4000
 *  SERVER_KEY_MAX_OUTPUT_TOKENS default 1200
 */
function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export interface ServerKeyLimits {
  perMinute: number;
  dailyPerIp: number;
  dailyTotal: number;
  maxAskChars: number;
  maxPasteChars: number;
  maxOutputTokens: number;
}

export function serverKeyLimits(): ServerKeyLimits {
  return {
    perMinute: envInt('SERVER_KEY_RATE_PER_MINUTE', 6),
    dailyPerIp: envInt('SERVER_KEY_DAILY_PER_IP', 40),
    dailyTotal: envInt('SERVER_KEY_DAILY_TOTAL', 400),
    maxAskChars: envInt('SERVER_KEY_MAX_ASK_CHARS', 1000),
    maxPasteChars: envInt('SERVER_KEY_MAX_PASTE_CHARS', 4000),
    maxOutputTokens: envInt('SERVER_KEY_MAX_OUTPUT_TOKENS', 1200),
  };
}

interface Bucket {
  minuteWindow: number;
  minuteCount: number;
  dayWindow: string;
  dayCount: number;
}

const buckets = new Map<string, Bucket>();
let globalDay = '';
let globalDayCount = 0;

export type ServerKeyCheck =
  | { ok: true }
  | { ok: false; status: 403 | 413 | 429; code: string; error: string };

export function checkServerKeyUse(opts: {
  ip: string;
  kind: 'ask' | 'paste';
  depth: string;
  queryLength: number;
  now?: number;
}): ServerKeyCheck {
  const limits = serverKeyLimits();
  if (opts.depth === 'deep') {
    return {
      ok: false,
      status: 403,
      code: 'DEEP_REQUIRES_OWN_KEY',
      error:
        'Deep depth runs on your own API key so the shared free stack stays available for everyone. Add your own free key in Keys, or use Quick or Checked depth.',
    };
  }
  const maxChars = opts.kind === 'paste' ? limits.maxPasteChars : limits.maxAskChars;
  if (opts.queryLength > maxChars) {
    return {
      ok: false,
      status: 413,
      code: 'SERVER_KEY_INPUT_TOO_LONG',
      error: `On the shared free stack, ${opts.kind === 'paste' ? 'pasted text' : 'questions'} are limited to ${maxChars} characters. Shorten it, or add your own API key in Keys for longer input.`,
    };
  }
  const now = opts.now ?? Date.now();
  const minuteWindow = Math.floor(now / 60000);
  const dayWindow = new Date(now).toISOString().slice(0, 10);
  if (globalDay !== dayWindow) {
    globalDay = dayWindow;
    globalDayCount = 0;
  }
  if (globalDayCount >= limits.dailyTotal) {
    return {
      ok: false,
      status: 429,
      code: 'SERVER_KEY_DAILY_CAP',
      error:
        'The shared free stack has reached today\'s limit. Add your own free key in Keys to keep asking, or come back tomorrow.',
    };
  }
  const bucket = buckets.get(opts.ip) ?? {
    minuteWindow,
    minuteCount: 0,
    dayWindow,
    dayCount: 0,
  };
  if (bucket.minuteWindow !== minuteWindow) {
    bucket.minuteWindow = minuteWindow;
    bucket.minuteCount = 0;
  }
  if (bucket.dayWindow !== dayWindow) {
    bucket.dayWindow = dayWindow;
    bucket.dayCount = 0;
  }
  if (bucket.minuteCount >= limits.perMinute) {
    return {
      ok: false,
      status: 429,
      code: 'SERVER_KEY_RATE_LIMIT',
      error:
        'Too many questions in a minute on the shared free stack. Wait a moment, or add your own free key in Keys.',
    };
  }
  if (bucket.dayCount >= limits.dailyPerIp) {
    return {
      ok: false,
      status: 429,
      code: 'SERVER_KEY_DAILY_IP_CAP',
      error:
        'You have reached today\'s shared free-stack limit. Add your own free key in Keys to keep asking.',
    };
  }
  bucket.minuteCount += 1;
  bucket.dayCount += 1;
  buckets.set(opts.ip, bucket);
  globalDayCount += 1;
  // Bound memory: drop stale buckets occasionally.
  if (buckets.size > 5000) {
    for (const [key, value] of buckets) {
      if (value.dayWindow !== dayWindow) buckets.delete(key);
    }
  }
  return { ok: true };
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim() || 'unknown';
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

/** Test helper: reset counters. */
export function resetServerKeyCounters(): void {
  buckets.clear();
  globalDay = '';
  globalDayCount = 0;
}
