'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { AvatarState } from '@/components/AletheiaAvatar';
import { FOX_POSTER } from '@/lib/foxVideos/poster';

/*
  Aletheia's avatar fox movement variants, extracted from the chosen
  avatar and re-encoded as alpha WebM (256px, green key removed,
  despilled) embedded in code chunks.

  Movement wiring:
    - Idle cycles gentle movements: idle -> waking -> idle ->
      working -> idle -> making, so she is visibly alive at rest.
    - Hovering her is attentive (waking), held while hovered, with
      a visible scale lift, the waking clip restarted from frame 0,
      and an "Attentive" status reported to the panel. Hover never
      interrupts real work (audit, verified, speaking).
    - Typing is listening (waking), wired in page.tsx.
    - Audit/search/check/deep is working, verified is milestone,
      speaking is making.

  Transitions never ghost: there is exactly ONE video element.
  The old double-buffer crossfade overlapped two alpha foxes and
  showed a double body. Now a swap dips sequentially through the
  poster still: current clip fades out (110ms), poster shows alone
  as the bridge, poster fades out, then the new clip fades in.
  Two fox bodies are never on screen at the same time.
  Reduced motion or video failure: static poster. Videos loop muted
  inline, pause offscreen or when the tab hides.
*/

type FoxVariant = 'idle' | 'waking' | 'working' | 'making' | 'milestone';
type Phase = 'bridge' | 'out' | 'pre-in' | 'in';

const VARIANT_FOR: Record<AvatarState, FoxVariant> = {
  idle: 'idle',
  attentive: 'waking',
  listening: 'waking',
  searching: 'working',
  checking: 'working',
  deep: 'working',
  verified: 'milestone',
  weak: 'working',
  notfound: 'working',
  premise: 'working',
  error: 'working',
  speaking: 'making',
};

/* Idle movement cycle: [variant, hold ms]. Blink clip is only one
   stop on the loop, never the whole show. */
const IDLE_CYCLE: Array<[FoxVariant, number]> = [
  ['idle', 4200],
  ['waking', 5200],
  ['idle', 3600],
  ['working', 5600],
  ['idle', 3600],
  ['making', 5600],
];

const LOADERS: Record<FoxVariant, () => Promise<string>> = {
  idle: () => import('@/lib/foxVideos/idle').then((m) => m.FOX_VIDEO_IDLE),
  waking: () => import('@/lib/foxVideos/waking').then((m) => m.FOX_VIDEO_WAKING),
  working: () => import('@/lib/foxVideos/working').then((m) => m.FOX_VIDEO_WORKING),
  making: () => import('@/lib/foxVideos/making').then((m) => m.FOX_VIDEO_MAKING),
  milestone: () => import('@/lib/foxVideos/milestone').then((m) => m.FOX_VIDEO_MILESTONE),
};

const cache = new Map<FoxVariant, string>();
const pending = new Map<FoxVariant, Promise<string>>();

function loadVariant(variant: FoxVariant): Promise<string> {
  const cached = cache.get(variant);
  if (cached) return Promise.resolve(cached);
  let promise = pending.get(variant);
  if (!promise) {
    promise = LOADERS[variant]().then((uri) => {
      cache.set(variant, uri);
      pending.delete(variant);
      return uri;
    });
    pending.set(variant, promise);
  }
  return promise;
}

interface CurrentClip {
  variant: FoxVariant;
  src: string;
}

export function FoxVideoAvatar({
  state,
  size = 136,
  onHoverChange,
}: {
  state: AvatarState;
  size?: number;
  onHoverChange?: (hovered: boolean) => void;
}) {
  const [reduced, setReduced] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(true);
  const [cycleIndex, setCycleIndex] = useState(0);
  const [current, setCurrent] = useState<CurrentClip | null>(null);
  const [phase, setPhase] = useState<Phase>('bridge');
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentRef = useRef<CurrentClip | null>(null);
  const phaseRef = useRef<Phase>('bridge');
  currentRef.current = current;
  phaseRef.current = phase;

  /* What she should be doing right now. Hover beats the idle cycle
     but never interrupts real work (audit, verified, speaking). */
  const baseVariant = VARIANT_FOR[state];
  const desired: FoxVariant =
    state === 'idle'
      ? hovered
        ? 'waking'
        : IDLE_CYCLE[cycleIndex][0]
      : baseVariant;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  /* Preload every movement after first paint so swaps are instant. */
  useEffect(() => {
    if (reduced) return;
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => {
          (Object.keys(LOADERS) as FoxVariant[]).forEach((v) => void loadVariant(v).catch(() => {}));
        }, { timeout: 2500 })
      : window.setTimeout(() => {
          (Object.keys(LOADERS) as FoxVariant[]).forEach((v) => void loadVariant(v).catch(() => {}));
        }, 600);
    return () => {
      if (window.cancelIdleCallback && typeof idle === 'number') window.cancelIdleCallback(idle);
      else window.clearTimeout(idle as number);
    };
  }, [reduced]);

  /* Idle cycle clock. Pauses while hovered (she holds attentive),
     hidden, offscreen, or in any non-idle state. */
  useEffect(() => {
    if (reduced || state !== 'idle' || hovered || !visible) return;
    const hold = IDLE_CYCLE[cycleIndex][1];
    const timer = window.setTimeout(
      () => setCycleIndex((i) => (i + 1) % IDLE_CYCLE.length),
      hold,
    );
    return () => window.clearTimeout(timer);
  }, [reduced, state, hovered, visible, cycleIndex]);

  /* Leaving idle resets the cycle so she always returns to a calm
     blink first, then starts moving again. */
  useEffect(() => {
    if (state !== 'idle') setCycleIndex(0);
  }, [state]);

  /* Visibility: pause the clip and the cycle offscreen/tab-hidden. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sync = () => setVisible(!document.hidden && root.dataset.onscreen !== '0');
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        root.dataset.onscreen = entry.isIntersecting ? '1' : '0';
      });
      sync();
    }, { threshold: 0.05 });
    io.observe(root);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, []);

  /* Swap to the desired variant by dipping through the poster.
     Sequential phases, one video element, never two bodies:
       in -> out (clip fades, poster hidden)
          -> bridge (poster alone while the new clip loads)
          -> pre-in (poster fades, new clip mounted at opacity 0)
          -> in (new clip fades up over the bare disc) */
  useEffect(() => {
    if (reduced) return;
    if (currentRef.current?.variant === desired && phaseRef.current === 'in') return;
    let cancelled = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => { timers.push(window.setTimeout(resolve, ms)); });
    const run = async () => {
      try {
        if (currentRef.current && phaseRef.current === 'in') {
          setPhase('out');
          await wait(125);
          if (cancelled) return;
        }
        setPhase('bridge');
        const [src] = await Promise.all([loadVariant(desired), wait(75)]);
        if (cancelled) return;
        setFailed(false);
        setCurrent({ variant: desired, src });
        setPhase('pre-in');
        await wait(80);
        if (cancelled) return;
        const video = videoRef.current;
        if (video) {
          video.currentTime = 0;
          void video.play().catch(() => {});
        }
        setPhase('in');
      } catch {
        if (!cancelled) { setFailed(true); setPhase('bridge'); }
      }
    };
    void run();
    return () => { cancelled = true; timers.forEach((t) => window.clearTimeout(t)); };
  }, [desired, reduced]);

  /* Play/pause with visibility; hovered attentive plays a touch
     faster so the reaction reads even mid-clip. */
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = hovered && state === 'idle' ? 1.15 : 1;
    if (visible && !reduced && phase === 'in') void video.play().catch(() => {});
    else if (!visible || reduced) video.pause();
  }, [visible, reduced, phase, current, hovered, state]);

  /* Hover reaction must be unmistakable even when the idle cycle
     already happens to be on the waking clip: restart it from
     frame 0 so she visibly perks up the moment the pointer lands.
     The scale lift is in CSS via data-fox-hovered. */
  useEffect(() => {
    if (!hovered || state !== 'idle') return;
    const video = videoRef.current;
    if (video && currentRef.current?.variant === 'waking' && phaseRef.current === 'in') {
      video.currentTime = 0;
      void video.play().catch(() => {});
    }
  }, [hovered, state]);

  const setHover = (next: boolean) => {
    setHovered(next);
    onHoverChange?.(next);
  };

  const showVideo = !reduced && !failed && current !== null;
  const posterVisible = reduced || failed || !current || phase === 'bridge';

  return (
    <span
      ref={rootRef}
      className="fox-video-avatar"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Aletheia the fox, ${hovered && state === 'idle' ? 'attentive' : state}`}
      data-fox-variant={current?.variant ?? 'poster'}
      data-fox-desired={desired}
      data-fox-state={state}
      data-fox-phase={phase}
      data-fox-hovered={hovered ? '1' : '0'}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      {/* Poster: instant paint, the single-body bridge between
          clips, reduced-motion still, and failure fallback. It is
          hidden whenever a clip is fading, so it never doubles
          with the video. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={FOX_POSTER}
        alt=""
        aria-hidden="true"
        className="fox-video-poster"
        style={{ opacity: posterVisible ? 1 : 0 }}
        draggable={false}
      />
      {showVideo && (
        <video
          ref={videoRef}
          className="fox-video"
          style={{ opacity: phase === 'in' ? 1 : 0 }}
          src={current.src}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          data-fox-layer={current.variant}
          onError={() => { setFailed(true); setPhase('bridge'); }}
        />
      )}
    </span>
  );
}
