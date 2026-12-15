'use client';

import React, { useEffect, useRef, useState } from 'react';
import { renderFoxWarp, FOX_WARP_REST, type FoxWarpParams } from '@/lib/foxWarp';
import { FOX_FULL, FOX_HEADCROP } from '@/lib/foxImage';

/*
  Aletheia, the exact chosen fox. Zero slicing: the whole image is
  rendered through a WebGL mesh warp (src/lib/foxWarp.ts) whose
  displacement weight is 0 at her paws and lower legs, rising to
  head, ears and tail. Legs stay anchored and pixel-identical.
  Blink and squint are feathered eyelid patches in sampled fur
  colour; gaze shifts sampling inside the iris. A spring container
  (transform-origin 50% 90%) adds macro motion, and the ground
  shadow counter-scales. If WebGL fails, the whole image shows.
  Reduced motion: one static frame. Small sizes: static head crop.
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

/* Macro container pose: x/y percent of size, rot degrees. */
interface Pose { x: number; y: number; rot: number; scale: number; squash: number }
const BASE: Pose = { x: 0, y: 0, rot: 0, scale: 1, squash: 1 };
const POSES: Record<AvatarState, Partial<Pose>> = {
  idle: {},
  attentive: { y: -1.2, rot: -1.6, scale: 1.025 },
  listening: { y: -1, rot: -3.6, scale: 1.03 },
  speaking: { y: -0.6, rot: -0.8, scale: 1.015 },
  searching: { y: -0.8, scale: 1.02 },
  checking: { y: 0.8, rot: 2.2, scale: 1.035 },
  deep: { y: 1.8, rot: 1.2, scale: 1.045, squash: 0.99 },
  verified: { y: -1.5, rot: -1.2, scale: 1.03 },
  weak: { y: 1.2, rot: 1.8, scale: 0.99, squash: 0.985 },
  notfound: { y: 2.2, rot: 2.2, scale: 0.985, squash: 0.98 },
  premise: { y: 0.4, rot: -0.8, scale: 1.02 },
  error: { y: 1.4, rot: -3, scale: 0.99 },
};

/* State lid closure (before blink is layered on top). */
const STATE_LIDS: Record<AvatarState, [number, number]> = {
  idle: [0, 0], attentive: [0, 0], listening: [0, 0], speaking: [0.08, 0.08],
  searching: [0.12, 0.12], checking: [0.55, 0.15], deep: [0.3, 0.3],
  verified: [0.42, 0.42], weak: [0.3, 0.22], notfound: [0.38, 0.38],
  premise: [0, 0], error: [0.4, 0.32],
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function statusColour(state: AvatarState): string {
  if (state === 'verified') return 'var(--verified)';
  if (state === 'weak') return 'var(--warning)';
  if (state === 'notfound' || state === 'premise' || state === 'error') return 'var(--danger)';
  return 'var(--accent)';
}

interface Entry { tick: (now: number) => void }
const entries = new Set<Entry>();
let schedulerRaf = 0;
function schedulerLoop(now: number) {
  schedulerRaf = requestAnimationFrame(schedulerLoop);
  entries.forEach((entry) => entry.tick(now));
}
function registerEntry(entry: Entry): () => void {
  entries.add(entry);
  if (entries.size === 1) schedulerRaf = requestAnimationFrame(schedulerLoop);
  return () => {
    entries.delete(entry);
    if (entries.size === 0) cancelAnimationFrame(schedulerRaf);
  };
}

/* Spring channels: macro pose plus warp params, one integrator. */
type Channels = Pose & FoxWarpParams;
const REST: Channels = { ...BASE, ...FOX_WARP_REST };
const CHANNEL_KEYS = Object.keys(REST) as Array<keyof Channels>;
const STIFF: Partial<Record<keyof Channels, number>> = {
  rot: 70, x: 70, headRot: 90, headX: 90, headY: 90,
  earL: 160, earR: 160, tail: 45, lidL: 260, lidR: 260,
  gazeX: 140, gazeY: 140, muzzle: 180,
};

export function AletheiaAvatar({
  state = 'idle',
  size = 120,
  label,
  onReady,
}: {
  state?: AvatarState;
  size?: number;
  label?: string;
  /**
   * Optional: fired once per size after the first warped canvas frame
   * has actually been drawn (the moment the crossfade starts).
   * The crossfade itself is internal; parents do not need to wire this.
   */
  onReady?: () => void;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const small = size < 56;
  const warp = size >= 64;
  /*
    Static exact fox, synchronously in the first render at opacity 1.
    The old dynamic import left the hero blank until its chunk landed.
    The canvas starts at opacity 0 and only crossfades in after
    renderFoxWarp reports a first frame actually drawn.
    readyForSize (not a plain boolean) means a size change falls back
    to the static image until the new size's first frame is drawn.
  */
  const src = small ? FOX_HEADCROP : FOX_FULL;
  const fullSrc = FOX_FULL;
  const [readyForSize, setReadyForSize] = useState<number | null>(null);
  const canvasReady = warp && readyForSize === size;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    const root = rootRef.current;
    const wrap = wrapRef.current;
    if (!root || !wrap || small || !fullSrc) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const val: Channels = { ...REST, ...POSES[stateRef.current] };
    const vel = {} as Record<keyof Channels, number>;
    for (const k of CHANNEL_KEYS) vel[k] = 0;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    let warpLive = false;

    const draw = () => {
      wrap.style.transform =
        `translate(${val.x}%, ${val.y}%) rotate(${val.rot}deg) ` +
        `scale(${val.scale / Math.sqrt(val.squash)}, ${val.scale * val.squash})`;
      const shadow = shadowRef.current;
      if (shadow) {
        const lift = clamp(-val.y / 7, 0, 1);
        shadow.style.transform = `translateX(-50%) scaleX(${1 - lift * 0.28})`;
        shadow.style.opacity = String(0.32 - lift * 0.16);
      }
      if (warp && canvasRef.current) {
        const ok = renderFoxWarp(canvasRef.current, fullSrc, val, size * dpr);
        if (ok && !warpLive) {
          // First frame is on the canvas: now, and only now, crossfade.
          // State drives the opacity styles in JSX so the CSS transition
          // runs; the static img stays opacity 1 until this moment, and
          // stays forever if WebGL/texture never becomes ready.
          warpLive = true;
          root.dataset.foxWarp = 'webgl';
          setReadyForSize(size);
          onReadyRef.current?.();
        }
      }
      root.dataset.rigRot = val.rot.toFixed(2);
      root.dataset.rigY = val.y.toFixed(2);
      root.dataset.rigLid = Math.max(val.lidL, val.lidR).toFixed(2);
      root.dataset.rigTail = val.tail.toFixed(3);
    };

    if (reduced) {
      root.dataset.reducedMotion = 'true';
      const [l, r] = STATE_LIDS[stateRef.current];
      val.lidL = l; val.lidR = r;
      // Texture may need a moment; retry the static frame briefly.
      draw();
      const retry = window.setInterval(draw, 250);
      const stop = window.setTimeout(() => window.clearInterval(retry), 3000);
      return () => { window.clearInterval(retry); window.clearTimeout(stop); };
    }

    let visible = true;
    let cursorX = 0;
    let cursorY = 0;
    let cursorSeen = false;
    let hoverUntil = 0;
    let stateSince = performance.now();
    let lastState = stateRef.current;
    let last = performance.now();
    const t0 = performance.now();
    // Blink schedule: idle double-blinks, others single.
    let nextBlink = t0 + 1400 + Math.random() * 2200;
    let blinkStart = -1;
    let blinkDouble = false;
    // Ear twitch schedule.
    let nextTwitch = t0 + 2600 + Math.random() * 3600;
    let twitchStart = -1;
    let twitchEar: 'earL' | 'earR' = 'earL';

    const onPointer = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      cursorX = clamp((e.clientX - (r.left + r.width / 2)) / Math.max(window.innerWidth, 1) * 2, -1, 1);
      cursorY = clamp((e.clientY - (r.top + r.height / 2)) / Math.max(window.innerHeight, 1) * 2, -1, 1);
      cursorSeen = true;
    };
    const onEnter = () => { hoverUntil = performance.now() + 1100; };
    const io = new IntersectionObserver(
      (es) => { visible = es[0]?.isIntersecting ?? true; },
      { threshold: 0.05 },
    );
    io.observe(root);
    window.addEventListener('pointermove', onPointer, { passive: true });
    root.addEventListener('pointerenter', onEnter);

    const entry: Entry = {
      tick: (now) => {
        if (document.hidden || !visible) { last = now; return; }
        const dt = clamp((now - last) / 1000, 0.001, 0.05);
        last = now;
        const t = (now - t0) / 1000;
        const st = stateRef.current;
        if (st !== lastState) { lastState = st; stateSince = now; }
        const stateT = (now - stateSince) / 1000;
        const hover = now < hoverUntil;

        const target: Channels = { ...REST, ...POSES[st] };
        // Breathing: chest warp plus a whisper of container bob.
        const breathRate = st === 'deep' ? 5.6 : st === 'searching' ? 3.4 : 4.2;
        target.breath = Math.sin(t * (Math.PI * 2 / breathRate));
        target.squash += target.breath * 0.006;
        target.y += target.breath * 0.35;
        // Tail sway, frozen on premise, fast wag when verified.
        if (st === 'verified') target.tail = Math.sin(t * 9) * 0.075;
        else if (st === 'premise') target.tail = 0;
        else if (st === 'error' || st === 'notfound') target.tail = Math.sin(t * 0.7) * 0.012;
        else target.tail = Math.sin(t * 0.95) * 0.038 + Math.sin(t * 0.37) * 0.014;

        // Gaze and head follow.
        if (cursorSeen && (st === 'idle' || st === 'attentive' || st === 'listening' || hover)) {
          target.gazeX = cursorX;
          target.gazeY = cursorY * 0.7;
          target.headRot = cursorX * 0.045;
          target.headX = cursorX * 0.008;
          target.headY = cursorY * 0.005;
          target.x += cursorX * 1.1;
          target.rot += cursorX * 1.6;
        }
        if (hover && st === 'idle') {
          // Buoyant: ears perk, lids open, gentle rise.
          target.earL = -0.55; target.earR = -0.55;
          target.y -= 1.6;
          const f = (hoverUntil - now) / 1100;
          target.y -= Math.abs(Math.sin(f * Math.PI * 2)) * 2.4;
          target.squash += Math.sin(f * Math.PI * 2) * 0.016;
        }
        if (st === 'listening') {
          target.earL = -0.4 + Math.sin(t * 2.1) * 0.18;
          target.earR = -0.25;
          target.headRot += -0.05 + Math.sin(t * 1.35) * 0.02;
        }
        if (st === 'speaking') {
          target.muzzle = 0.55 + Math.sin(t * 11) * 0.45;
          target.y += -Math.abs(Math.sin(t * 3.4)) * 0.8;
          target.headRot += Math.sin(t * 1.7) * 0.025;
          target.earL = Math.sin(t * 3.4) * 0.12;
          target.earR = Math.sin(t * 3.4 + 0.6) * 0.12;
        }
        if (st === 'searching') {
          const scan = Math.sin(t * 1.6);
          target.headRot = scan * 0.085;
          target.headX = scan * 0.014;
          target.x += scan * 2.0;
          target.rot += scan * 2.4;
          // Gaze darts: stepped targets, spring makes them snap.
          const step = Math.floor(t / 0.72);
          target.gazeX = Math.sin(step * 12.9898) * 0.95;
          target.gazeY = Math.cos(step * 7.233) * 0.45;
          // Ear radar: alternating perk.
          target.earL = Math.max(0, Math.sin(t * 2.4)) * -0.6;
          target.earR = Math.max(0, Math.sin(t * 2.4 + Math.PI)) * -0.6;
        }
        if (st === 'checking') {
          // Freeze, skeptical tilt, one-eye squint (STATE_LIDS).
          target.headRot = 0.06 + Math.sin(t * 0.8) * 0.012;
          target.gazeX = 0.25;
          target.gazeY = 0.35;
          target.breath *= 0.45;
        }
        if (st === 'deep') {
          target.headY = 0.012 + Math.sin(t * 0.85) * 0.004;
          target.headRot = Math.sin(t * 0.6) * 0.03;
          target.gazeY = 0.3;
        }
        if (st === 'verified' && stateT < 1.7) {
          const jump = Math.abs(Math.sin(stateT * Math.PI * 1.6)) * Math.max(0, 1 - stateT / 1.7);
          target.y -= jump * 6.0;
          target.squash += jump * 0.03;
          target.headY -= jump * 0.012; // nod through the jump
          target.earL = -jump * 0.7;
          target.earR = -jump * 0.7;
        }
        if (st === 'verified') target.breath = Math.abs(target.breath) * 0.9; // chest puff
        if (st === 'premise') {
          // Hard brake: recoil, ears snap, then firm stillness.
          if (stateT < 0.55) {
            const k = Math.sin((stateT / 0.55) * Math.PI);
            target.x -= k * 2.6;
            target.rot -= k * 2.2;
            target.headX -= k * 0.016;
            target.headRot -= k * 0.05;
          }
          target.earL = -0.85;
          target.earR = -0.85;
          target.gazeX = 0;
          target.gazeY = -0.1;
          target.breath *= 0.35;
        }
        if (st === 'notfound' && stateT < 1.3) {
          target.headRot += Math.sin(stateT * 10) * 0.035 * (1 - stateT / 1.3);
        }
        if (st === 'weak') {
          target.headRot += Math.sin(t * 2.4) * 0.02;
          target.gazeY = 0.45;
        }
        if (st === 'error') {
          target.x += Math.sin(t * 26) * 0.35; // micro-shake
          target.headRot += Math.sin(t * 2.2) * 0.045;
          target.earL = 0.55;
          target.earR = 0.55; // droopy
          target.gazeY = 0.55;
        }
        if (st === 'attentive') {
          target.earL = -0.3;
          target.earR = -0.3;
        }

        // Ear micro-twitch, idle-family states only.
        if (now >= nextTwitch && (st === 'idle' || st === 'attentive')) {
          twitchStart = now;
          twitchEar = Math.random() < 0.5 ? 'earL' : 'earR';
          nextTwitch = now + 3000 + Math.random() * 4200;
        }
        if (twitchStart > 0) {
          const tw = (now - twitchStart) / 1000;
          if (tw < 0.42) target[twitchEar] += Math.sin(tw * Math.PI * 4.5) * (1 - tw / 0.42) * 0.8;
          else twitchStart = -1;
        }

        // Blink: scheduled, double in idle, layered over state lids.
        if (now >= nextBlink && blinkStart < 0) {
          blinkStart = now;
          blinkDouble = st === 'idle' && Math.random() < 0.45;
        }
        let blink = 0;
        if (blinkStart > 0) {
          const bt = (now - blinkStart) / 1000;
          const one = (x: number) => (x < 0 || x > 0.24 ? 0 : Math.sin((x / 0.24) * Math.PI));
          blink = Math.max(one(bt), blinkDouble ? one(bt - 0.34) : 0);
          if (bt > (blinkDouble ? 0.62 : 0.28)) {
            blinkStart = -1;
            nextBlink = now + 2400 + Math.random() * 2800;
          }
        }
        const [sl, sr] = STATE_LIDS[st];
        target.lidL = clamp(Math.max(sl, blink), 0, 1);
        target.lidR = clamp(Math.max(sr, blink), 0, 1);
        if (hover && st === 'idle') { target.lidL *= 0.3; target.lidR *= 0.3; }

        for (const k of CHANNEL_KEYS) {
          const stiff = STIFF[k] ?? 95;
          const damp = 2 * Math.sqrt(stiff) * (k === 'tail' || k === 'earL' || k === 'earR' ? 0.55 : 0.82);
          const force = (target[k] - val[k]) * stiff - vel[k] * damp;
          vel[k] += force * dt;
          val[k] += vel[k] * dt;
        }
        draw();
      },
    };
    const unregister = registerEntry(entry);
    draw();

    return () => {
      unregister();
      io.disconnect();
      window.removeEventListener('pointermove', onPointer);
      root.removeEventListener('pointerenter', onEnter);
    };
  }, [small, warp, size, fullSrc]);

  return (
    <span
      ref={rootRef}
      role="img"
      aria-label={label ?? `Aletheia, ${state}`}
      data-avatar-state={state}
      data-avatar-size={small ? 'small' : size >= 96 ? 'large' : 'medium'}
      data-exact-fox="true"
      data-fox-ready={canvasReady ? 'true' : 'false'}
      data-fox-warp={canvasReady ? 'webgl' : 'static'}
      className={small ? 'avatar-root avatar-fox-small' : 'avatar-root avatar-fox-exact'}
      style={{ width: size, height: size }}
    >
      {!small && <span ref={shadowRef} className="avatar-ground-shadow" aria-hidden="true" />}
      {!small && state === 'verified' && <span className="avatar-verdict-ring" aria-hidden="true" />}
      <span ref={wrapRef} className="avatar-fox-wrap" aria-hidden="true">
        {/* Always rendered with a real src at opacity 1: no blank hero,
            and the permanent fallback if WebGL never draws a frame. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="avatar-fox-img"
          src={src}
          alt=""
          draggable={false}
          decoding="sync"
          fetchPriority={size >= 96 ? 'high' : 'auto'}
          style={{
            opacity: canvasReady ? 0 : 1,
            transition: 'opacity 240ms ease',
          }}
        />
        {warp && (
          <canvas
            ref={canvasRef}
            className="avatar-fox-canvas"
            style={{
              opacity: canvasReady ? 1 : 0,
              transition: 'opacity 240ms ease',
            }}
          />
        )}
      </span>
      {size >= 34 && (
        <span className="avatar-status-dot" aria-hidden="true" style={{ background: statusColour(state) }} />
      )}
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
      <h1 className="display-type text-[26px] font-semibold">Aletheia, the exact fox</h1>
      <p className="mt-1 text-[14px] text-[var(--text-muted)]">
        Twelve poses of the exact chosen fox, whole image, zero slicing.
        A mesh warp moves her head, ears, chest and tail while her legs
        stay anchored. She blinks, her gaze follows you, she squints
        while checking, wags when proven, and brakes hard on a false
        premise.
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
        The same exact fox at favicon, header, conversation, host and hero sizes.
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
