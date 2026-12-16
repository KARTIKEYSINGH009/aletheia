'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AvatarState } from '@/components/AletheiaAvatar';
import { FOX_POSTER } from '@/lib/foxVideos/poster';

/*
  Aletheia's avatar fox movement variants, extracted from the chosen
  avatar and re-encoded as alpha WebM (256px, green key removed,
  despilled) embedded in code chunks.

  Why she used to only blink: the idle variant is a blink/breathing
  loop, and idle was the state she sat in almost all the time.
  Searching also mapped to idle, and focus/typing stopped mattering
  after the first completed turn. Now:
    - Idle cycles gentle movements: idle -> waking -> idle ->
      working -> idle -> making, so she is visibly alive at rest.
    - Hovering her is attentive (waking).
    - Typing is listening (waking), wired in page.tsx.
    - Audit/search/check/deep is working, verified is milestone,
      speaking is making.
  All variants preload after first paint, and state changes
  double-buffer crossfade: the new clip starts playing underneath
  at opacity 0, fades in over 350ms, then the old clip is removed.
  Reduced motion or video failure: static poster. Videos loop muted
  inline, pause offscreen or when the tab hides.
*/

type FoxVariant = 'idle' | 'waking' | 'working' | 'making' | 'milestone';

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

interface Layer {
  key: number;
  variant: FoxVariant;
  src: string;
  /** True once this layer is the visible front layer. */
  front: boolean;
}

let layerSeq = 0;

export function FoxVideoAvatar({ state, size = 136 }: { state: AvatarState; size?: number }) {
  const [reduced, setReduced] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(true);
  const [cycleIndex, setCycleIndex] = useState(0);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const videoRefs = useRef(new Map<number, HTMLVideoElement>());
  const desiredRef = useRef<FoxVariant>('idle');

  /* What she should be doing right now. Hover beats the idle cycle
     but never interrupts real work (audit, verified, speaking). */
  const baseVariant = VARIANT_FOR[state];
  const desired: FoxVariant =
    state === 'idle'
      ? hovered
        ? 'waking'
        : IDLE_CYCLE[cycleIndex][0]
      : baseVariant;
  desiredRef.current = desired;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  /* Preload every movement after first paint so state changes swap
     instantly instead of waiting on a chunk. */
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

  /* Visibility: pause clips and the cycle offscreen or tab-hidden. */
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

  /* Swap to the desired variant with a crossfade. The incoming clip
     is added under the front layer, starts playing, then fades in;
     the old layer is dropped after the fade. */
  useEffect(() => {
    if (reduced) return;
    let alive = true;
    loadVariant(desired)
      .then((src) => {
        if (!alive || desiredRef.current !== desired) return;
        setFailed(false);
        setLayers((prev) => {
          const front = prev[prev.length - 1];
          if (front && front.variant === desired && front.front) return prev;
          const layer: Layer = { key: ++layerSeq, variant: desired, src, front: false };
          return [...prev.slice(-1), layer];
        });
      })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [desired, reduced]);

  const promoteLayer = useCallback((key: number) => {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx === -1 || prev[idx].front) return prev;
      /* Only promote if this layer is still the desired movement. */
      if (prev[idx].variant !== desiredRef.current) {
        return prev.filter((l) => l.key !== key);
      }
      return prev.map((l) => ({ ...l, front: l.key === key }));
    });
    /* Drop the faded-out layer once the crossfade has finished. */
    window.setTimeout(() => {
      setLayers((prev) => (prev.length > 1 ? prev.filter((l) => l.front) : prev));
    }, 420);
  }, []);

  /* Play the front (and incoming) clips, pause everything else. */
  useEffect(() => {
    layers.forEach((layer, i) => {
      const video = videoRefs.current.get(layer.key);
      if (!video) return;
      const shouldPlay = visible && !reduced && i === layers.length - 1;
      if (shouldPlay) void video.play().catch(() => setFailed(true));
      else video.pause();
    });
  }, [layers, visible, reduced]);

  const frontVariant = layers.length > 0 ? layers[layers.length - 1].variant : desired;
  const showVideo = !reduced && !failed && layers.length > 0;

  return (
    <span
      ref={rootRef}
      className="fox-video-avatar"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Aletheia the fox, ${state}`}
      data-fox-variant={frontVariant}
      data-fox-desired={desired}
      data-fox-state={state}
      data-fox-hovered={hovered ? '1' : '0'}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {/* Poster under the video: instant paint, reduced-motion still,
          and the fallback if the video cannot play. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={FOX_POSTER} alt="" aria-hidden="true" className="fox-video-poster" draggable={false} />
      {showVideo && layers.map((layer) => (
        <video
          key={layer.key}
          ref={(el) => {
            if (el) videoRefs.current.set(layer.key, el);
            else videoRefs.current.delete(layer.key);
          }}
          className="fox-video"
          style={{ opacity: layer.front ? 1 : 0 }}
          src={layer.src}
          poster={FOX_POSTER}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          data-fox-layer={layer.variant}
          onCanPlay={(e) => {
            void e.currentTarget.play().catch(() => {});
            promoteLayer(layer.key);
          }}
          onError={() => setFailed(true)}
        />
      ))}
    </span>
  );
}
