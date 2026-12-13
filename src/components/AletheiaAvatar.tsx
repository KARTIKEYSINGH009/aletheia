'use client';

import React, { useEffect, useRef } from 'react';
import {
  FOX_TAIL, FOX_BODY, FOX_LEGR, FOX_HEAD, FOX_EARL, FOX_EARR,
  FOX_BROWL, FOX_BROWR, FOX_HEADCROP, FOX_PART_POS,
} from '@/lib/foxAvatar';

/*
  Aletheia, the fox. Kartikey's exact chosen character, recreated as a
  puppet with bones: the original image was cut out from its green
  background and sliced into rig parts (tail, body, front leg, head,
  ears, brows) with inpainted overlaps, embedded as data URLs.
  Eyelids and mouth cavity are small recreated overlays matching her
  fur. Spring physics per bone channel, squash and stretch, secondary
  lag on ears and tail, blinking, cursor gaze by head turn, breathing.
  States set target poses; springs settle with overshoot.
  This is our recreation of the puppet method, not any internal
  pipeline of another product. Reduced motion: still pose.
*/

export type AvatarState =
  | 'idle' | 'attentive' | 'searching' | 'checking' | 'deep'
  | 'verified' | 'weak' | 'notfound' | 'premise' | 'error'
  | 'listening' | 'speaking';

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
  error: 'That run broke. Try again, or run me extractive with no key.',
  listening: 'Listening. Say it plainly, I will check every claim in it.',
  speaking: 'Here is what I found.',
};

type Channel =
  | 'rootY' | 'squash' | 'rootRot' | 'breathe' | 'headTilt' | 'headX' | 'headY'
  | 'earL' | 'earR' | 'browY' | 'browAngle' | 'lid' | 'lidAsym' | 'mouth'
  | 'tail' | 'leg' | 'lean';

type Pose = Record<Channel, number>;

const BASE: Pose = {
  rootY: 0, squash: 1, rootRot: 0, breathe: 1, headTilt: 0, headX: 0, headY: 0,
  earL: 0, earR: 0, browY: 0, browAngle: 0, lid: 0, lidAsym: 0, mouth: 0,
  tail: 0, leg: 0, lean: 0,
};

/* Ear positive = perk outward. Leg positive = paw raised forward.
   Head tilt degrees, translations in canvas percent-ish units. */
const POSES: Record<AvatarState, Partial<Pose>> = {
  idle: {},
  attentive: { headTilt: -4, headY: -0.8, lean: 0.8, earL: 5, earR: 5, browY: -0.7, lid: -0.25, tail: 3 },
  listening: { headTilt: -8, lean: 1, earL: 6, earR: 1, browY: -0.9, lid: 0.1, tail: 2 },
  speaking: { earL: 3, earR: 3, browY: -0.5, tail: 4 },
  searching: { earL: 5, earR: 5, browY: 0.3, browAngle: 4, lid: 0.15, tail: 5 },
  checking: { headTilt: 7, headY: 1, lean: 1.2, earL: 6, earR: -2, lid: 0.2, lidAsym: 0.55, browY: 0.5, browAngle: 6, leg: 6 },
  deep: { headY: 2.2, headTilt: 2, lean: 1.4, earL: -4, earR: -4, lid: 0.45, browY: 0.7, browAngle: 7, tail: -2 },
  verified: { earL: 7, earR: 7, browY: -1.2, lid: 0.55, mouth: 0.35, tail: 8, leg: 17 },
  weak: { headTilt: 5, rootY: 1, earL: -5, earR: 2, browY: -0.9, browAngle: -7, lid: 0.25, tail: -4, squash: 0.985 },
  notfound: { rootY: 1.8, headY: 2.4, headTilt: 3, earL: -6, earR: -6, lid: 0.5, browY: -0.6, browAngle: -6, tail: -6, squash: 0.98 },
  premise: { lean: -1.2, headY: -0.6, earL: 5, earR: 5, lid: 0.3, browY: 0.8, browAngle: 8, leg: 33, tail: -3 },
  error: { headTilt: -5, headY: 1.2, earL: -7, earR: -7, browY: -1, browAngle: -8, lid: 0.7, mouth: 0.25, tail: -5 },
};

const CHANNELS = Object.keys(BASE) as Channel[];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function statusColour(state: AvatarState): string {
  if (state === 'verified') return 'var(--verified)';
  if (state === 'weak') return 'var(--warning)';
  if (state === 'notfound' || state === 'premise' || state === 'error') return 'var(--danger)';
  return 'var(--accent)';
}

/* Canvas is the sliced image space, 1056 x 1461. Part positions are
   percent of canvas; pivots below are percent too. */
const PARTS = [
  { name: 'tail', src: FOX_TAIL, pos: FOX_PART_POS.tail, origin: '12% 22%' },
  { name: 'body', src: FOX_BODY, pos: FOX_PART_POS.body, origin: '42% 88%' },
  { name: 'legR', src: FOX_LEGR, pos: FOX_PART_POS.legR, origin: '50% 6%' },
] as const;

export function AletheiaAvatar({
  state = 'idle',
  size = 120,
  label,
}: {
  state?: AvatarState;
  size?: number;
  label?: string;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const small = size < 56;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || small) return;
    const part = (n: string) => root.querySelector<HTMLElement>(`[data-part="${n}"]`);
    const els = {
      root: part('root'), tail: part('tail'), body: part('body'), leg: part('legR'),
      head: part('head'), earL: part('earL'), earR: part('earR'),
      browL: part('browL'), browR: part('browR'),
      lidL: part('lidL'), lidR: part('lidR'), mouth: part('mouth'),
    };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const val: Pose = { ...BASE, ...POSES[stateRef.current] };
    const vel = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<Channel, number>;

    const render = () => {
      const v = val;
      if (els.root) els.root.style.transform =
        `translateY(${v.rootY.toFixed(2)}%) rotate(${v.rootRot.toFixed(2)}deg) scale(${(2 - v.squash).toFixed(3)}, ${v.squash.toFixed(3)})`;
      if (els.tail) els.tail.style.transform = `rotate(${v.tail.toFixed(2)}deg)`;
      if (els.body) els.body.style.transform =
        `translateX(${v.lean.toFixed(2)}%) scale(${(2 - v.breathe).toFixed(3)}, ${v.breathe.toFixed(3)})`;
      if (els.leg) els.leg.style.transform = `rotate(${(-v.leg).toFixed(2)}deg)`;
      if (els.head) els.head.style.transform =
        `translate(${v.headX.toFixed(2)}%, ${(v.headY + v.lean * 0.4).toFixed(2)}%) rotate(${v.headTilt.toFixed(2)}deg)`;
      if (els.earL) els.earL.style.transform = `rotate(${(-v.earL).toFixed(2)}deg)`;
      if (els.earR) els.earR.style.transform = `rotate(${v.earR.toFixed(2)}deg)`;
      if (els.browL) els.browL.style.transform =
        `translateY(${v.browY.toFixed(2)}%) rotate(${v.browAngle.toFixed(2)}deg)`;
      if (els.browR) els.browR.style.transform =
        `translateY(${v.browY.toFixed(2)}%) rotate(${(-v.browAngle).toFixed(2)}deg)`;
      const lidL = clamp(v.lid + v.lidAsym, -0.3, 1);
      const lidR = clamp(v.lid, -0.3, 1);
      if (els.lidL) els.lidL.style.transform = `scaleY(${clamp(0.25 + lidL * 0.95, 0.05, 1.2).toFixed(3)})`;
      if (els.lidR) els.lidR.style.transform = `scaleY(${clamp(0.25 + lidR * 0.95, 0.05, 1.2).toFixed(3)})`;
      if (els.mouth) {
        const m = clamp(v.mouth, 0, 1);
        els.mouth.style.transform = `scale(1, ${Math.max(0.06, m).toFixed(3)})`;
        els.mouth.style.opacity = m > 0.05 ? '1' : '0';
      }
      root.dataset.rigHeadTilt = v.headTilt.toFixed(2);
      root.dataset.rigEarL = v.earL.toFixed(2);
      root.dataset.rigTail = v.tail.toFixed(2);
      root.dataset.rigMouth = clamp(v.mouth, 0, 1).toFixed(2);
      root.dataset.rigBlink = val.lid > 0.6 ? '1' : '0';
    };

    if (reduced) {
      root.dataset.reducedMotion = 'true';
      render();
      return;
    }

    let raf = 0;
    let running = true;
    let visible = true;
    let gazeX = 0, gazeY = 0;
    let waveUntil = 0;
    let blinkStart = -1, blinkCount = 0;
    let nextBlink = performance.now() + 1400 + Math.random() * 2200;
    let fidgetUntil = 0, fidgetKind = 0, nextFidget = performance.now() + 3600;
    let stateSince = performance.now();
    let lastState = stateRef.current;
    let last = performance.now();
    const t0 = performance.now();

    const onPointer = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      gazeX = clamp(((e.clientX - (r.left + r.width / 2)) / Math.max(window.innerWidth, 1)) * 2.4, -1, 1);
      gazeY = clamp(((e.clientY - (r.top + r.height / 2)) / Math.max(window.innerHeight, 1)) * 2.4, -1, 1);
    };
    const onEnter = () => { waveUntil = performance.now() + 1300; };
    const io = new IntersectionObserver(
      (entries) => { visible = entries[0]?.isIntersecting ?? true; },
      { threshold: 0.05 }
    );
    io.observe(root);
    window.addEventListener('pointermove', onPointer, { passive: true });
    root.addEventListener('pointerenter', onEnter);

    const tick = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      if (document.hidden || !visible) { last = now; return; }
      const dt = clamp((now - last) / 1000, 0.001, 0.05);
      last = now;
      const t = (now - t0) / 1000;
      const st = stateRef.current;
      if (st !== lastState) { lastState = st; stateSince = now; }
      const stateT = (now - stateSince) / 1000;

      const pose: Pose = { ...BASE, ...POSES[st] };
      /* Breathing, idle sway, tail wag with lag, ear sway. */
      pose.breathe += Math.sin(t * (Math.PI * 2 / 4.2)) * 0.008;
      pose.rootY += Math.sin(t * (Math.PI * 2 / 4.2) + 0.6) * 0.35;
      pose.headTilt += Math.sin(t * 0.45) * 1.4 + Math.sin(t * 0.21 + 2) * 0.9;
      pose.earL += Math.sin(t * 1.1 + 0.7) * 1.6;
      pose.earR += Math.sin(t * 1.1 + 1.2) * 1.6;
      pose.tail += Math.sin(t * (st === 'verified' || st === 'speaking' ? 5.2 : 1.9)) *
        (st === 'verified' ? 5 : st === 'speaking' ? 3.4 : 2.2);

      /* Micro fidgets: ear twitch, head cock, tail flick, paw tap. */
      if (now > nextFidget && (st === 'idle' || st === 'attentive')) {
        fidgetKind = Math.floor(Math.random() * 4);
        fidgetUntil = now + 600;
        nextFidget = now + 3600 + Math.random() * 4400;
      }
      if (now < fidgetUntil) {
        const f = Math.sin(((fidgetUntil - now) / 600) * Math.PI);
        if (fidgetKind === 0) pose.earL += f * 7;
        if (fidgetKind === 1) pose.headTilt += f * 4;
        if (fidgetKind === 2) pose.tail += f * 7;
        if (fidgetKind === 3) pose.leg += f * 7;
      }

      /* Gaze by head turn toward cursor; scanning when searching. */
      if (st === 'searching') {
        const scan = Math.sin(t * 1.7);
        pose.headTilt += scan * 6;
        pose.headX += scan * 2.2;
        pose.earL += Math.sin(t * 3.4) * 3;
        pose.earR += Math.sin(t * 3.4 + Math.PI) * 3;
      } else if (st === 'checking') {
        pose.headX += Math.sin(t * 1.2) * 1.1;
        pose.leg += Math.abs(Math.sin(t * 5)) * 3;
      } else if (st === 'deep') {
        pose.headX += Math.sin(t * 0.7) * 0.8;
        pose.headY += Math.sin(t * 0.9) * 0.4;
      } else {
        pose.headTilt += gazeX * 5;
        pose.headX += gazeX * 1.8;
        pose.headY += gazeY * 1.1;
        pose.earL += Math.abs(gazeX) * 2;
        pose.earR += Math.abs(gazeX) * 2;
      }

      if (st === 'speaking') {
        const viseme = ((Math.floor(t * 6.5) % 4) + 4) % 4;
        pose.mouth = [0.04, 0.42, 0.95, 0.62][viseme] + Math.abs(Math.sin(t * 13)) * 0.06;
        pose.headY += Math.abs(Math.sin(t * 3.25)) * 0.7;
        pose.earL += Math.sin(t * 6.5) * 2.4;
        pose.earR += Math.sin(t * 6.5 + 0.5) * 2.4;
      }
      if (st === 'listening') {
        pose.headTilt += Math.sin(t * 1.4) * 1.4;
        pose.earL += Math.sin(t * 2.8) * 2.4;
      }
      /* Verified: joyful jump with squash, ears up, tail wagging. */
      if (st === 'verified' && stateT < 1.8) {
        const jump = Math.abs(Math.sin(stateT * Math.PI * 1.7)) * Math.max(0, 1 - stateT / 1.8);
        pose.rootY -= jump * 7;
        pose.squash += jump * 0.05 - (stateT > 0.4 && stateT < 0.58 ? 0.05 : 0);
        pose.rootRot += Math.sin(stateT * Math.PI * 3.4) * 3 * (1 - stateT / 1.8);
        pose.earL += jump * 5;
        pose.earR += jump * 5;
      }
      /* Premise: paw raised in stop, head shake, then firm still. */
      if (st === 'premise' && stateT < 0.9) {
        const decay = 1 - stateT / 0.9;
        pose.headTilt += Math.sin(stateT * 26) * 3.6 * decay;
        pose.headX += Math.sin(stateT * 26) * 1.6 * decay;
      }
      if (st === 'notfound' && stateT < 1.4) {
        pose.headTilt += Math.sin(stateT * 9) * 3 * (1 - stateT / 1.4);
      }
      if (st === 'weak') {
        pose.rootRot += Math.sin(t * 2.6) * 1.4;
        pose.headTilt += Math.sin(t * 2.6) * 1.4;
      }
      if (st === 'error') {
        pose.rootRot += Math.sin(t * 2.3) * 3.4;
        pose.headX += Math.sin(t * 29) * 0.5;
        pose.rootY += Math.abs(Math.sin(t * 14.5)) * 0.6;
      }
      /* Hover: happy bounce, ears perk, paw wave. */
      if (now < waveUntil && st === 'idle') {
        pose.rootY -= Math.abs(Math.sin(now / 140)) * 2.6;
        pose.leg = 24 + Math.sin(now / 70) * 9;
        pose.earL = 7; pose.earR = 7;
        pose.browY = -1;
        pose.headTilt += 3;
      }

      /* Blinking over her sleepy half-lids, occasional double. */
      if (blinkStart < 0 && now > nextBlink && st !== 'error') {
        blinkStart = now;
        blinkCount = Math.random() < 0.2 ? 2 : 1;
      }
      if (blinkStart >= 0) {
        const phase = (now - blinkStart) / 170;
        if (phase >= blinkCount) {
          blinkStart = -1;
          nextBlink = now + 3200 + Math.random() * 3400;
        } else {
          pose.lid = Math.max(pose.lid, Math.sin((phase % 1) * Math.PI));
        }
      }

      /* Springs: ears and tail looser for plush lag. */
      for (const c of CHANNELS) {
        const fast = c === 'lid' || c === 'mouth';
        const loose = c === 'earL' || c === 'earR' || c === 'tail';
        const stiff = fast ? 320 : loose ? 55 : 92;
        const damp = fast ? 34 : loose ? 6.8 : 14.5;
        const force = (pose[c] - val[c]) * stiff - vel[c] * damp;
        vel[c] += force * dt;
        val[c] += vel[c] * dt;
      }
      render();
    };
    raf = requestAnimationFrame(tick);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('pointermove', onPointer);
      root.removeEventListener('pointerenter', onEnter);
    };
  }, [small]);

  if (small) {
    return (
      <span
        ref={rootRef}
        role="img"
        aria-label={label ?? `Aletheia, ${state}`}
        data-avatar-state={state}
        data-avatar-size="small"
        className="avatar-root avatar-fox-small"
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={FOX_HEADCROP} alt="" draggable={false} />
        {size >= 34 && (
          <span className="avatar-status-dot" aria-hidden="true" style={{ background: statusColour(state) }} />
        )}
      </span>
    );
  }

  const imgStyle = (pos: { left: number; top: number; width: number; height: number }, origin: string) =>
    ({
      position: 'absolute',
      left: `${pos.left}%`, top: `${pos.top}%`,
      width: `${pos.width}%`, height: `${pos.height}%`,
      transformOrigin: origin,
      pointerEvents: 'none',
      userSelect: 'none',
    }) as React.CSSProperties;

  return (
    <span
      ref={rootRef}
      role="img"
      aria-label={label ?? `Aletheia, ${state}`}
      data-avatar-state={state}
      data-avatar-size={size >= 96 ? 'large' : 'medium'}
      className="avatar-root"
      style={{ width: size, height: size }}
    >
      <span className="avatar-fox-stage" aria-hidden="true">
        <span className="avatar-fox-shadow" />
        <span data-part="root" className="avatar-fox-root">
          {PARTS.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.name} data-part={p.name} src={p.src} alt="" draggable={false}
              style={imgStyle(p.pos, p.origin)} />
          ))}
          {/* Head bone: head, ears, brows, eyelids, mouth move together */}
          <span data-part="head" className="avatar-fox-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-part="headImg" src={FOX_HEAD} alt="" draggable={false}
              style={imgStyle(FOX_PART_POS.head, '50% 92%')} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-part="earL" src={FOX_EARL} alt="" draggable={false}
              style={imgStyle(FOX_PART_POS.earL, '58% 90%')} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-part="earR" src={FOX_EARR} alt="" draggable={false}
              style={imgStyle(FOX_PART_POS.earR, '42% 90%')} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-part="browL" src={FOX_BROWL} alt="" draggable={false}
              style={imgStyle(FOX_PART_POS.browL, '50% 50%')} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-part="browR" src={FOX_BROWR} alt="" draggable={false}
              style={imgStyle(FOX_PART_POS.browR, '50% 50%')} />
            {/* Recreated eyelids matching her orange fur, blink bones */}
            <span data-part="lidL" className="avatar-fox-lid" style={{ left: '17.5%', top: '23.4%' }} />
            <span data-part="lidR" className="avatar-fox-lid" style={{ left: '35.2%', top: '23.4%' }} />
            {/* Recreated mouth cavity under her nose, speaking bone */}
            <span data-part="mouth" className="avatar-fox-mouth" />
          </span>
        </span>
      </span>
      <span className="avatar-status-dot" aria-hidden="true" style={{ background: statusColour(state) }} />
    </span>
  );
}

const SHEET_STATES: Array<{ state: AvatarState; plain: string }> = [
  { state: 'idle', plain: 'Idle, ready' },
  { state: 'attentive', plain: 'Listening to you type' },
  { state: 'listening', plain: 'Listening to your voice' },
  { state: 'speaking', plain: 'Speaking her verdict' },
  { state: 'searching', plain: 'Searching live sources' },
  { state: 'checking', plain: 'Checking claims' },
  { state: 'deep', plain: 'Deep re-search' },
  { state: 'verified', plain: 'Verified, proven' },
  { state: 'weak', plain: 'Weak backing' },
  { state: 'notfound', plain: 'Not found' },
  { state: 'premise', plain: 'False premise, stop' },
  { state: 'error', plain: 'Error, fault' },
];

const SHEET_SIZES = [24, 34, 64, 128, 200];

/** State and size sheet, shown only with ?avatar-states=1. For review. */
export function AvatarStateSheet() {
  return (
    <section aria-label="Avatar state sheet" className="border border-[var(--border-strong)] bg-[var(--surface)] p-5">
      <h1 className="display-type text-[26px] font-semibold">Aletheia, the fox puppet</h1>
      <p className="mt-1 text-[14px] text-[var(--text-muted)]">
        Twelve poses, one rigged fox. Head, ears, brows, eyelids, mouth,
        front paw and tail are separate bones on springs. She blinks,
        breathes, follows your cursor, and her tail wags when proven.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-px border border-[var(--border)] bg-[var(--border)] sm:grid-cols-3 lg:grid-cols-4">
        {SHEET_STATES.map(({ state, plain }) => (
          <figure key={state} className="flex flex-col items-center gap-2 bg-[var(--surface)] px-3 py-4 text-center">
            <AletheiaAvatar state={state} size={128} />
            <figcaption>
              <span className="micro-label block text-[var(--accent)]">{state}</span>
              <span className="mt-0.5 block text-[12.5px] text-[var(--text-soft)]">{plain}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <h2 className="display-type mt-8 text-[20px] font-semibold">Legibility at size</h2>
      <p className="mt-1 text-[14px] text-[var(--text-muted)]">
        The same fox at favicon, header, conversation, host and hero sizes.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-8 border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
        {SHEET_SIZES.map((size) => (
          <figure key={size} className="flex flex-col items-center gap-2 text-center">
            <AletheiaAvatar state="idle" size={size} />
            <figcaption className="micro-label text-[var(--text-muted)]">{size}px</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
