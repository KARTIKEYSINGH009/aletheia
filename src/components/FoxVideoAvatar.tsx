'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { AvatarState } from '@/components/AletheiaAvatar';
import { FOX_POSTER } from '@/lib/foxVideos/poster';

/*
  Aletheia's avatar fox movement variants, extracted from the chosen
  avatar and re-encoded as alpha WebM (256px, green key removed,
  despilled) embedded in code chunks.

  Movement wiring is state-driven only, never random:
    - Normal chat/idle is the idea movement (making/bubble).
    - Trace/research/search/check/deep is the laptop (working).
    - Verified is milestone, speaking is making.
    - Typing is listening (waking), wired in page.tsx.
    - Unverifiable/weak/notfound/premise/error is waking tilt.
    - Hover is only an attentive look: small lift + status text.
      It never swaps clip or triggers a random pose, and never
      interrupts the movement synced to the actual work.

  Transitions never ghost: there is exactly ONE video element.
  The old double-buffer crossfade overlapped two alpha foxes and
  showed a double body. Now a swap dips sequentially through the
  poster still: current clip fades out (110ms), poster shows alone
  as the bridge, poster fades out, then the new clip fades in.
  Two fox bodies are never on screen at the same time.
  Reduced motion or video failure: static poster. Clips play slower
  than raw, hold a calm still gap of a few seconds, then repeat only
  while the synced work continues. Verdicts play once and settle.
*/

type FoxVariant = 'idle' | 'waking' | 'working' | 'making' | 'milestone';
type Phase = 'bridge' | 'out' | 'pre-in' | 'in' | 'rest';

interface Movement {
  variant: FoxVariant;
  /** Slower than the raw clip so she feels calm, not replayed. */
  rate: number;
  /** Calm still gap after one play before the movement repeats. */
  restMs: number;
  /** Verdict movements play once, then she settles to calm idle.
      Work movements repeat only while that work is still running,
      always with a rest gap. Nothing loops back-to-back. */
  repeat: 'rest-loop' | 'once-settle';
}

const MOVEMENT_FOR: Record<AvatarState, Movement> = {
  idle: { variant: 'making', rate: 0.78, restMs: 4500, repeat: 'rest-loop' },
  /* Attentive uses the full-body making clip, not the idle close-up:
     the idle source is a bust crop with legs cut at the frame edge. */
  attentive: { variant: 'making', rate: 0.75, restMs: 5000, repeat: 'rest-loop' },
  listening: { variant: 'waking', rate: 0.85, restMs: 3200, repeat: 'rest-loop' },
  searching: { variant: 'working', rate: 0.82, restMs: 2600, repeat: 'rest-loop' },
  checking: { variant: 'working', rate: 0.82, restMs: 2600, repeat: 'rest-loop' },
  deep: { variant: 'working', rate: 0.8, restMs: 3000, repeat: 'rest-loop' },
  verified: { variant: 'milestone', rate: 0.9, restMs: 1400, repeat: 'once-settle' },
  weak: { variant: 'waking', rate: 0.85, restMs: 1400, repeat: 'once-settle' },
  notfound: { variant: 'waking', rate: 0.85, restMs: 1400, repeat: 'once-settle' },
  premise: { variant: 'waking', rate: 0.85, restMs: 1400, repeat: 'once-settle' },
  error: { variant: 'waking', rate: 0.85, restMs: 1400, repeat: 'once-settle' },
  speaking: { variant: 'making', rate: 0.8, restMs: 3000, repeat: 'rest-loop' },
};

const SETTLE: Movement = { variant: 'making', rate: 0.75, restMs: 5000, repeat: 'rest-loop' };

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
  size = 92,
  onHoverChange,
}: {
  state: AvatarState;
  size?: number;
  onHoverChange?: (hovered: boolean) => void;
}) {
  const [reduced, setReduced] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(true);
  const [current, setCurrent] = useState<CurrentClip | null>(null);
  const [phase, setPhase] = useState<Phase>('bridge');
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentRef = useRef<CurrentClip | null>(null);
  const phaseRef = useRef<Phase>('bridge');
  const stateRef = useRef<AvatarState>(state);
  const visibleRef = useRef(true);
  const restTimerRef = useRef<number | null>(null);
  const playedForRef = useRef<string>('');
  const [settled, setSettled] = useState(false);
  const [plays, setPlays] = useState(0);
  currentRef.current = current;
  phaseRef.current = phase;
  stateRef.current = state;
  visibleRef.current = visible;

  /* Synced to chat work only. Hover deliberately does not change
     the desired clip, so no random pose on hover. */
  const movement = settled ? SETTLE : MOVEMENT_FOR[state];
  const desired: FoxVariant = movement.variant;

  /* A new state always earns its own movement once. */
  useEffect(() => { setSettled(false); }, [state]);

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
    const workGroup = (st: AvatarState) => st === 'searching' || st === 'checking' || st === 'deep';
    const sameWork = workGroup(state) && workGroup(stateRef.current) && playedForRef.current !== '';
    if (currentRef.current?.variant === desired && (phaseRef.current === 'in' || phaseRef.current === 'rest')
      && (playedForRef.current === state || sameWork || settled)) return;
    playedForRef.current = state;
    if (restTimerRef.current) { window.clearTimeout(restTimerRef.current); restTimerRef.current = null; }
    let cancelled = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => { timers.push(window.setTimeout(resolve, ms)); });
    const run = async () => {
      try {
        if (currentRef.current && (phaseRef.current === 'in' || phaseRef.current === 'rest')) {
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
          video.playbackRate = movement.rate;
          video.currentTime = 0;
          setPlays((n) => n + 1);
          void video.play().catch(() => {});
        }
        setPhase('in');
      } catch {
        if (!cancelled) { setFailed(true); setPhase('bridge'); }
      }
    };
    void run();
    return () => { cancelled = true; timers.forEach((t) => window.clearTimeout(t)); };
  }, [desired, movement.rate, reduced, state, settled]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = movement.rate;
    if (visible && !reduced && phase === 'in' && !video.ended) void video.play().catch(() => {});
    else if (!visible || reduced) video.pause();
  }, [visible, reduced, phase, current, movement.rate]);

  /* One play, then a calm still gap. The last frame holds for a
     few seconds; she never replays the same movement every second.
     Verdicts settle to calm idle after their single play. */
  const onEnded = () => {
    const video = videoRef.current;
    if (!video || reduced) return;
    video.pause();
    setPhase('rest');
    const active = settled ? SETTLE : MOVEMENT_FOR[stateRef.current];
    const schedule = (ms: number) => {
      restTimerRef.current = window.setTimeout(() => {
        restTimerRef.current = null;
        if (!visibleRef.current) { schedule(1000); return; }
        if (active.repeat === 'once-settle' && !settled) { setSettled(true); return; }
        const v = videoRef.current;
        if (!v) return;
        setPhase('out');
        window.setTimeout(() => {
          v.playbackRate = active.rate;
          v.currentTime = 0;
          setPlays((n) => n + 1);
          void v.play().catch(() => {});
          setPhase('in');
        }, 140);
      }, ms);
    };
    schedule(active.restMs);
  };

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
      data-fox-settled={settled ? '1' : '0'}
      data-fox-plays={plays}
      data-fox-rate={movement.rate}
      data-fox-rest-ms={movement.restMs}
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
          style={{ opacity: phase === 'in' || phase === 'rest' ? 1 : 0 }}
          src={current.src}
          autoPlay
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          data-fox-layer={current.variant}
          onEnded={onEnded}
          onError={() => { setFailed(true); setPhase('bridge'); }}
        />
      )}
    </span>
  );
}
