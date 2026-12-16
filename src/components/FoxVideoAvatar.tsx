'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { AvatarState } from '@/components/AletheiaAvatar';
import { FOX_POSTER } from '@/lib/foxVideos/poster';

/*
  Aletheia's avatar fox movement variants, extracted from the chosen
  avatar and re-encoded as alpha WebM (256px, green key removed,
  despilled) embedded in code chunks, lazy-loaded per state so the
  first paint carries only the poster still.

  Variant map (avatar engine name -> Aletheia state):
    idle                 -> idle
    waking               -> attentive, listening
    connecting (= idle)  -> searching
    working / waiting    -> checking, deep, weak, notfound, premise, error
    milestone_level_up   -> verified
    making_something     -> speaking

  Reduced motion or video failure: static poster. Videos loop muted
  inline, pause offscreen or when the tab hides.
*/

type FoxVariant = 'idle' | 'waking' | 'working' | 'making' | 'milestone';

const VARIANT_FOR: Record<AvatarState, FoxVariant> = {
  idle: 'idle',
  attentive: 'waking',
  listening: 'waking',
  searching: 'idle',
  checking: 'working',
  deep: 'working',
  verified: 'milestone',
  weak: 'working',
  notfound: 'working',
  premise: 'working',
  error: 'working',
  speaking: 'making',
};

const LOADERS: Record<FoxVariant, () => Promise<string>> = {
  idle: () => import('@/lib/foxVideos/idle').then((m) => m.FOX_VIDEO_IDLE),
  waking: () => import('@/lib/foxVideos/waking').then((m) => m.FOX_VIDEO_WAKING),
  working: () => import('@/lib/foxVideos/working').then((m) => m.FOX_VIDEO_WORKING),
  making: () => import('@/lib/foxVideos/making').then((m) => m.FOX_VIDEO_MAKING),
  milestone: () => import('@/lib/foxVideos/milestone').then((m) => m.FOX_VIDEO_MILESTONE),
};

const cache = new Map<FoxVariant, string>();

export function FoxVideoAvatar({ state, size = 136 }: { state: AvatarState; size?: number }) {
  const variant = VARIANT_FOR[state];
  const [src, setSrc] = useState<string | null>(cache.get(variant) ?? null);
  const [failed, setFailed] = useState(false);
  const [reduced, setReduced] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const cached = cache.get(variant);
    if (cached) { setSrc(cached); setFailed(false); return; }
    let alive = true;
    LOADERS[variant]()
      .then((uri) => { cache.set(variant, uri); if (alive) { setSrc(uri); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [variant, reduced]);

  /* Pause when hidden or offscreen, resume when visible again. */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || reduced) return;
    const sync = () => {
      if (document.hidden) video.pause();
      else void video.play().catch(() => setFailed(true));
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !document.hidden) void video.play().catch(() => setFailed(true));
        else video.pause();
      });
    }, { threshold: 0.05 });
    io.observe(video);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, [src, reduced]);

  const showVideo = !reduced && !failed && src !== null;

  return (
    <span
      className="fox-video-avatar"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Aletheia the fox, ${state}`}
      data-fox-variant={variant}
      data-fox-state={state}
    >
      {/* Poster under the video: instant paint, reduced-motion still,
          and the fallback if the video cannot play. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={FOX_POSTER} alt="" aria-hidden="true" className="fox-video-poster" draggable={false} />
      {showVideo && (
        <video
          key={variant}
          ref={videoRef}
          className="fox-video"
          src={src}
          poster={FOX_POSTER}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
