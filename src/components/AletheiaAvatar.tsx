'use client';

import React, { useEffect, useState } from 'react';

/*
  Aletheia's living avatar: a geometric truth sentinel.
  Precision-instrument face, original design: rounded-square head plate,
  twin node eyes on a spine, hairline circuit traces, centre verdict node.
  Inline SVG + CSS animation only. No glow, no gradients, no emoji.
  States are wired to real pipeline state by the caller.
  Reduced motion: static dignified pose, state still readable by node colour.
*/

export type AvatarState =
  | 'idle'
  | 'attentive'
  | 'searching'
  | 'checking'
  | 'deep'
  | 'verified'
  | 'weak'
  | 'notfound'
  | 'premise'
  | 'error';

export const AVATAR_LINES: Record<AvatarState, string> = {
  idle: 'Hi, I am Aletheia. Ask me anything factual, or paste text and I will check it claim by claim.',
  attentive: 'I am listening. Type your question and press Ask.',
  searching: 'Searching live sources for you...',
  checking: 'Checking every claim against the passages I fetched...',
  deep: 'Going deeper. Searching again for the claims I could not prove yet...',
  verified: 'Proven. Every step traces to a live source.',
  weak: 'Mostly there, but some claims are only weakly backed. I marked them honestly.',
  notfound: 'I could not prove part of that from live sources. I marked exactly where.',
  premise: 'Wait. That question rests on a false premise. I corrected it first, with proof.',
  error: 'Something broke on that run. Try again, or run extractive mode with no key.',
};

function nodeColour(state: AvatarState): string {
  if (state === 'verified') return 'var(--verified)';
  if (state === 'weak') return 'var(--warning)';
  if (state === 'notfound' || state === 'premise' || state === 'error') return 'var(--danger)';
  return 'var(--accent)';
}

export function AletheiaAvatar({
  state = 'idle',
  size = 120,
  label,
}: {
  state?: AvatarState;
  size?: number;
  label?: string;
}) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const node = nodeColour(state);
  return (
    <span
      role="img"
      aria-label={label ?? `Aletheia avatar, ${state}`}
      data-avatar-state={state}
      className={`avatar-root ${paused ? 'avatar-paused' : ''}`}
      style={{ width: size, height: size, color: node }}
    >
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" className="avatar-svg">
        <g className="avatar-head">
          {/* Antenna trace to verdict node */}
          <path d="M60 6 V18" stroke="var(--border-strong)" strokeWidth="2" />
          <rect className="avatar-antenna-node" x="55" y="1" width="10" height="10" fill={node} />
          {/* Head plate */}
          <rect x="18" y="18" width="84" height="86" rx="20" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="2.5" />
          <rect x="26" y="26" width="68" height="70" rx="14" fill="none" stroke="var(--border)" strokeWidth="1.5" />
          {/* Circuit traces, cheeks to centre spine */}
          <path d="M26 78 H44 V88 H54" fill="none" stroke="var(--border-strong)" strokeWidth="1.8" className="avatar-trace" />
          <path d="M94 78 H76 V88 H66" fill="none" stroke="var(--border-strong)" strokeWidth="1.8" className="avatar-trace" />
          <rect x="22" y="74" width="7" height="7" fill="var(--border-strong)" />
          <rect x="91" y="74" width="7" height="7" fill="var(--border-strong)" />
          {/* Brows */}
          <path d="M34 42 H52" stroke="var(--text-muted)" strokeWidth="3" strokeLinecap="square" className="avatar-brow avatar-brow-l" />
          <path d="M68 42 H86" stroke="var(--text-muted)" strokeWidth="3" strokeLinecap="square" className="avatar-brow avatar-brow-r" />
          {/* Eyes: twin nodes on the spine */}
          <g className="avatar-eyes">
            <circle cx="43" cy="56" r="10" fill="none" stroke="var(--text)" strokeWidth="2.5" />
            <circle cx="77" cy="56" r="10" fill="none" stroke="var(--text)" strokeWidth="2.5" />
            <g className="avatar-pupils">
              <rect x="39" y="52" width="8" height="8" fill={node} className="avatar-pupil" />
              <rect x="73" y="52" width="8" height="8" fill={node} className="avatar-pupil" />
            </g>
            {/* Happy arcs, verified only */}
            <path d="M34 58 Q43 48 52 58" fill="none" stroke="var(--verified)" strokeWidth="3" className="avatar-happy" />
            <path d="M68 58 Q77 48 86 58" fill="none" stroke="var(--verified)" strokeWidth="3" className="avatar-happy" />
            {/* Fault X, error only */}
            <path d="M37 50 L49 62 M49 50 L37 62" stroke="var(--danger)" strokeWidth="3" className="avatar-fault" />
            <path d="M71 50 L83 62 M83 50 L71 62" stroke="var(--danger)" strokeWidth="3" className="avatar-fault" />
          </g>
          {/* Centre verdict node on the spine */}
          <polygon className="avatar-verdict-node" points="60,64 68,72 60,80 52,72" fill={node} />
          {/* Mouth: calm line, smile arc, flat stop, concerned dip */}
          <path d="M48 92 H72" stroke="var(--text)" strokeWidth="3" strokeLinecap="square" className="avatar-mouth avatar-mouth-calm" />
          <path d="M47 89 Q60 99 73 89" fill="none" stroke="var(--verified)" strokeWidth="3" className="avatar-mouth avatar-mouth-smile" />
          <path d="M48 94 Q60 87 72 94" fill="none" stroke="var(--warning)" strokeWidth="3" className="avatar-mouth avatar-mouth-concern" />
          {/* Premise stop rule */}
          <rect x="30" y="84" width="60" height="4" fill="var(--danger)" className="avatar-stop-rule" />
        </g>
      </svg>
    </span>
  );
}

const SHEET_STATES: Array<{ state: AvatarState; plain: string }> = [
  { state: 'idle', plain: 'Idle, ready' },
  { state: 'attentive', plain: 'Listening to you type' },
  { state: 'searching', plain: 'Searching live sources' },
  { state: 'checking', plain: 'Checking claims' },
  { state: 'deep', plain: 'Deep re-search' },
  { state: 'verified', plain: 'Verified, proven' },
  { state: 'weak', plain: 'Weak backing' },
  { state: 'notfound', plain: 'Not found' },
  { state: 'premise', plain: 'False premise, stop' },
  { state: 'error', plain: 'Error, fault' },
];

/** State sheet, shown only with ?avatar-states=1. For review, not the product flow. */
export function AvatarStateSheet() {
  return (
    <section aria-label="Avatar state sheet" className="border border-[var(--border-strong)] bg-[var(--surface)] p-5">
      <h1 className="display-type text-[26px] font-semibold">Aletheia avatar, every state</h1>
      <p className="mt-1 text-[14px] text-[var(--text-muted)]">
        One sentinel, ten readable moods. Colour and node carry the state even with motion off.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-px border border-[var(--border)] bg-[var(--border)] sm:grid-cols-3 lg:grid-cols-5">
        {SHEET_STATES.map(({ state, plain }) => (
          <figure key={state} className="flex flex-col items-center gap-2 bg-[var(--surface)] px-3 py-4 text-center">
            <AletheiaAvatar state={state} size={104} />
            <figcaption>
              <span className="micro-label block text-[var(--accent)]">{state}</span>
              <span className="mt-0.5 block text-[12.5px] text-[var(--text-soft)]">{plain}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
