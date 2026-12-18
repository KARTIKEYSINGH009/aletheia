'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, History, Keyboard, Mic, MicOff, Pause, PhoneOff, Play, RotateCcw, X } from 'lucide-react';
import { FoxVideoAvatar } from '@/components/FoxVideoAvatar';
import type { AvatarState } from '@/components/AletheiaAvatar';
import {
  AUDIO_BLOCK_SAMPLES,
  LIVE_INPUT_RATE,
  LIVE_OUTPUT_RATE,
  LIVE_WS,
  applyEdgeFades,
  base64ToBytes,
  bytesToBase64,
  concatFloat,
  floatToPcm16,
  isNearBottom,
  latestSentence,
  liveSetup,
  mergeTranscriptChunk,
  nextAudioStart,
  pcm16ToFloat,
  resampleFloat,
  voiceDisplayState,
  type VoiceBaseStatus,
  type VoiceDisplayStatus,
} from '@/lib/liveVoice';

type Line = { who: string; text: string };

const SAMPLE_LINES: Line[] = [
  { who: 'You', text: 'Does this line check out?' },
  { who: 'Aletheia', text: 'I traced it to the source. Found it, this line checks out.' },
];

const STATUS_LABEL: Record<VoiceDisplayStatus, string> = {
  idle: 'Ready',
  connecting: 'Connecting',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  muted: 'Muted',
  paused: 'Paused',
  error: 'Voice stopped',
};

const FOX_STATE: Record<VoiceDisplayStatus, AvatarState> = {
  idle: 'attentive',
  connecting: 'listening',
  listening: 'listening',
  thinking: 'attentive',
  speaking: 'speaking',
  muted: 'attentive',
  paused: 'attentive',
  error: 'weak',
};

/*
  Centered Companion voice stage. The fox is the room: full-screen cream,
  fox unboxed on a hairline floor, only the latest sentence under her in
  karaoke reveal, tiny controls along the bottom. No modal card, no mic
  circle, no scrolling transcript box, no start button. Opening the stage
  starts the session at once; older lines live in History, on demand.
  Audio underneath is unchanged: gapless jitter-buffered playback and
  merged one-paragraph-per-turn transcript.
*/
export function LiveVoicePanel({
  open,
  sample = false,
  onClose,
  onType,
  onStatus,
}: {
  open: boolean;
  sample?: boolean;
  onClose: () => void;
  onType?: () => void;
  onStatus: (s: VoiceDisplayStatus) => void;
}) {
  const [baseStatus, setBaseStatus] = useState<VoiceBaseStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [pinned, setPinned] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inCtxRef = useRef<AudioContext | null>(null);
  const outCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const nextTimeRef = useRef(0);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const pendingRef = useRef<Float32Array[]>([]);
  const pendingSamplesRef = useRef(0);
  const flushTimerRef = useRef<number | null>(null);
  const thinkTimerRef = useRef<number | null>(null);
  const aliveRef = useRef(false);
  const startedRef = useRef(false);
  const mutedRef = useRef(false);
  const pausedRef = useRef(false);
  const openTurnRef = useRef<string | null>(null);
  const linesRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);

  const display = voiceDisplayState(baseStatus, muted, paused);

  useEffect(() => { onStatus(display); }, [display, onStatus]);

  const setPinnedBoth = (value: boolean) => {
    pinnedRef.current = value;
    setPinned(value);
  };

  const scrollToLatest = useCallback((smooth = true) => {
    const el = linesRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // History follows the newest line unless scrolled up to read.
  useEffect(() => {
    if (!historyOpen || !pinnedRef.current) return;
    const frame = requestAnimationFrame(() => scrollToLatest(true));
    return () => cancelAnimationFrame(frame);
  }, [lines, historyOpen, scrollToLatest]);

  const onTranscriptScroll = () => {
    const el = linesRef.current;
    if (!el) return;
    setPinnedBoth(isNearBottom(el.scrollTop, el.clientHeight, el.scrollHeight));
  };

  const clearPlayback = useCallback((fadeMs = 18) => {
    pendingRef.current = [];
    pendingSamplesRef.current = 0;
    const ctx = outCtxRef.current;
    const gain = gainRef.current;
    if (ctx && gain && sourcesRef.current.length) {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
      const stopping = sourcesRef.current;
      window.setTimeout(() => {
        stopping.forEach((s) => {
          try { s.stop(); } catch { /* already ended */ }
        });
        if (gainRef.current === gain) {
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(1, ctx.currentTime);
        }
      }, fadeMs + 4);
    } else {
      sourcesRef.current.forEach((s) => {
        try { s.stop(); } catch { /* already ended */ }
      });
    }
    sourcesRef.current = [];
    nextTimeRef.current = 0;
  }, []);

  const stop = useCallback(() => {
    aliveRef.current = false;
    startedRef.current = false;
    if (flushTimerRef.current !== null) {
      window.clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (thinkTimerRef.current !== null) {
      window.clearTimeout(thinkTimerRef.current);
      thinkTimerRef.current = null;
    }
    try { wsRef.current?.close(); } catch { /* already closed */ }
    wsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void inCtxRef.current?.close().catch(() => {});
    inCtxRef.current = null;
    clearPlayback(8);
    void outCtxRef.current?.close().catch(() => {});
    outCtxRef.current = null;
    gainRef.current = null;
    mutedRef.current = false;
    pausedRef.current = false;
    setMuted(false);
    setPaused(false);
    setHistoryOpen(false);
    setBaseStatus('idle');
  }, [clearPlayback]);

  const addLine = (who: string, text: string) => {
    if (!text.trim()) return;
    const append = openTurnRef.current === who;
    openTurnRef.current = who;
    setLines((prev) => {
      const last = prev[prev.length - 1];
      if (append && last && last.who === who) {
        return [...prev.slice(0, -1), { who, text: mergeTranscriptChunk(last.text, text) }];
      }
      return [...prev.slice(-29), { who, text: mergeTranscriptChunk('', text) }];
    });
  };

  const closeTurn = () => {
    openTurnRef.current = null;
  };

  // Gapless playback: tiny network chunks are coalesced into 80ms blocks and
  // butt-scheduled against the previous block, behind a 180ms jitter cushion.
  const flushAudio = useCallback((force = false) => {
    const ctx = outCtxRef.current;
    const gain = gainRef.current;
    if (!ctx || !gain || pendingSamplesRef.current === 0) return;
    const queuedAhead = nextTimeRef.current - ctx.currentTime;
    if (!force && pendingSamplesRef.current < AUDIO_BLOCK_SAMPLES && queuedAhead > 0.1) return;

    const samples = applyEdgeFades(concatFloat(pendingRef.current));
    pendingRef.current = [];
    pendingSamplesRef.current = 0;
    if (samples.length === 0) return;

    const buf = ctx.createBuffer(1, samples.length, LIVE_OUTPUT_RATE);
    buf.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    const at = nextAudioStart(ctx.currentTime, nextTimeRef.current);
    src.start(at);
    nextTimeRef.current = at + buf.duration;
    sourcesRef.current.push(src);
    setBaseStatus('speaking');
    src.onended = () => {
      sourcesRef.current = sourcesRef.current.filter((s) => s !== src);
      if (aliveRef.current && sourcesRef.current.length === 0 && pendingSamplesRef.current === 0) {
        setBaseStatus('listening');
      }
    };
  }, []);

  const play = useCallback((b64: string) => {
    if (pausedRef.current) return;
    const bytes = base64ToBytes(b64);
    const usable = bytes.byteLength - (bytes.byteLength % 2);
    if (usable <= 4) return;
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, usable / 2);
    const floats = pcm16ToFloat(pcm);
    pendingRef.current.push(floats);
    pendingSamplesRef.current += floats.length;
    flushAudio(false);
  }, [flushAudio]);

  const startMic = async (ws: WebSocket, stream: MediaStream) => {
    const ctx = new AudioContext();
    inCtxRef.current = ctx;
    await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const code = `class P extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('pcm',P)`;
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const node = new AudioWorkletNode(ctx, 'pcm');
    let batch: Float32Array[] = [];
    let batchSamples = 0;
    node.port.onmessage = (e) => {
      if (ws.readyState !== WebSocket.OPEN || mutedRef.current || pausedRef.current) return;
      const resampled = resampleFloat(e.data as Float32Array, ctx.sampleRate, LIVE_INPUT_RATE);
      batch.push(resampled);
      batchSamples += resampled.length;
      if (batchSamples < 320) return;
      const pcm = floatToPcm16(concatFloat(batch));
      batch = [];
      batchSamples = 0;
      ws.send(JSON.stringify({
        realtimeInput: {
          audio: { data: bytesToBase64(new Uint8Array(pcm.buffer)), mimeType: 'audio/pcm;rate=16000' },
        },
      }));
    };
    src.connect(node);
  };

  const start = useCallback(async () => {
    if (startedRef.current) return;
    startedRef.current = true;
    setError('');
    setLines([]);
    setPinnedBoth(true);
    closeTurn();
    setBaseStatus('connecting');
    aliveRef.current = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone needs a secure page. Open Aletheia over HTTPS, then try again.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const res = await fetch('/api/live-token', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { token?: string; model?: string; error?: string };
      if (!res.ok || !data.token || !data.model) throw new Error(data.error || 'Live voice token failed.');

      const outCtx = new AudioContext();
      outCtxRef.current = outCtx;
      await outCtx.resume().catch(() => {});
      const gain = outCtx.createGain();
      gain.gain.value = 1;
      gain.connect(outCtx.destination);
      gainRef.current = gain;
      nextTimeRef.current = 0;
      pendingRef.current = [];
      pendingSamplesRef.current = 0;
      flushTimerRef.current = window.setInterval(() => flushAudio(false), 25);

      const ws = new WebSocket(`${LIVE_WS}?access_token=${encodeURIComponent(data.token)}`);
      wsRef.current = ws;
      ws.onopen = () => {
        ws.send(JSON.stringify({ setup: liveSetup(data.model!) }));
      };
      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text());
          if (msg.setupComplete) {
            setBaseStatus('listening');
            await startMic(ws, stream);
          }
          const sc = msg.serverContent;
          if (!sc) return;
          if (sc.inputTranscription?.text) {
            addLine('You', sc.inputTranscription.text);
            // A short silence after your words means she is thinking.
            if (thinkTimerRef.current !== null) window.clearTimeout(thinkTimerRef.current);
            thinkTimerRef.current = window.setTimeout(() => {
              if (aliveRef.current && !pausedRef.current) {
                setBaseStatus((s) => (s === 'speaking' ? s : 'thinking'));
              }
            }, 900);
          }
          if (sc.outputTranscription?.text) {
            if (thinkTimerRef.current !== null) window.clearTimeout(thinkTimerRef.current);
            addLine('Aletheia', sc.outputTranscription.text);
          }
          for (const part of sc.modelTurn?.parts || []) {
            if (part.inlineData?.data) play(part.inlineData.data);
          }
          if (sc.turnComplete || sc.generationComplete) {
            closeTurn();
            flushAudio(true);
          }
          if (sc.interrupted) {
            closeTurn();
            clearPlayback();
            if (aliveRef.current) setBaseStatus('listening');
          }
        } catch { /* ignore malformed frame */ }
      };
      ws.onerror = () => {
        if (aliveRef.current) {
          setError('Gemini Live connection failed. Check the server key and Live model access.');
          setBaseStatus('error');
        }
      };
      ws.onclose = (e) => {
        if (aliveRef.current && e.code !== 1000) {
          setError(`Gemini Live closed (${e.code}). ${e.reason || 'Token or model access may have failed.'}`);
          setBaseStatus('error');
          aliveRef.current = false;
          startedRef.current = false;
        }
      };
    } catch (e) {
      aliveRef.current = false;
      startedRef.current = false;
      const name = e instanceof DOMException ? e.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Microphone permission is off. Allow the mic for this site in your browser, then try again.'
          : name === 'NotFoundError'
            ? 'No microphone found on this device. Connect one, then try again.'
            : e instanceof Error ? e.message : 'Live voice could not start.',
      );
      setBaseStatus('error');
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, [clearPlayback, flushAudio, play]);

  // Instant start: opening the stage is the start. Sample mode never
  // touches the mic, it only shows the stage with labelled sample lines.
  useEffect(() => {
    if (!open) {
      stop();
      return;
    }
    if (sample) {
      setLines(SAMPLE_LINES);
      setBaseStatus('speaking');
      return;
    }
    void start();
  }, [open, sample, start, stop]);

  useEffect(() => () => stop(), [stop]);

  const end = useCallback(() => {
    stop();
    onClose();
  }, [onClose, stop]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      mutedRef.current = !m;
      streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = m; });
      return !m;
    });
  }, []);

  const togglePause = useCallback(() => {
    setPaused((p) => {
      pausedRef.current = !p;
      if (!p) clearPlayback();
      else if (aliveRef.current) setBaseStatus('listening');
      return !p;
    });
  }, [clearPlayback]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (historyOpen) setHistoryOpen(false);
        else end();
      } else if (e.key.toLowerCase() === 'm') toggleMute();
      else if (e.key.toLowerCase() === 'p') togglePause();
      else if (e.key.toLowerCase() === 'h') setHistoryOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, historyOpen, end, toggleMute, togglePause]);

  if (!open) return null;

  const latest = lines[lines.length - 1];
  const sentence = latest ? latestSentence(latest.text) : '';
  const words = sentence ? sentence.split(' ') : [];
  const activeWord = display === 'speaking' ? Math.max(0, words.length - 2) : words.length;
  const hint =
    display === 'connecting' ? 'One moment. She is waking up.'
    : display === 'listening' ? 'Speak naturally. Interrupt her anytime.'
    : display === 'thinking' ? 'She heard you. Thinking.'
    : display === 'muted' ? 'Your mic is off. She cannot hear you.'
    : display === 'paused' ? 'Paused. Nothing is being heard or said.'
    : display === 'error' ? 'Voice could not start.'
    : '';

  return (
    <div className="voice-stage" role="dialog" aria-modal="true" aria-label="Live voice with Aletheia">
      <header className="voice-stage-top">
        <span className="voice-stage-brand">ALETHEIA</span>
        <span className={`voice-stage-state is-${display}`} aria-live="polite">
          <span className="voice-stage-dot" aria-hidden="true" />
          {sample ? 'SAMPLE' : STATUS_LABEL[display]}
        </span>
      </header>

      <main className="voice-stage-center">
        <div className={`voice-stage-fox is-${display}`}>
          <FoxVideoAvatar state={FOX_STATE[display]} size={280} />
        </div>
        <div className="voice-stage-floor" aria-hidden="true" />
        <p className="voice-stage-name">Aletheia</p>
        <div className="voice-stage-line" aria-live="polite">
          {error ? (
            <>
              <p className="voice-stage-error">{error}</p>
              <button type="button" className="voice-stage-retry" onClick={() => void start()}>
                <RotateCcw aria-hidden="true" /> Try again
              </button>
            </>
          ) : sentence ? (
            <>
              {latest.who === 'You' && <span className="voice-stage-who">You</span>}
              <p className="voice-stage-sentence">
                {words.map((word, i) => (
                  <span
                    key={`${i}-${word}`}
                    className={i < activeWord ? 'is-said' : i === activeWord ? 'is-now' : 'is-next'}
                  >
                    {word}{i < words.length - 1 ? ' ' : ''}
                  </span>
                ))}
              </p>
            </>
          ) : (
            <p className="voice-stage-hint">{hint}</p>
          )}
          {sentence && hint && <p className="voice-stage-hint">{hint}</p>}
        </div>
      </main>

      <nav className="voice-stage-controls" aria-label="Voice controls">
        <button type="button" aria-pressed={muted} onClick={toggleMute}>
          <span className="voice-stage-btn">{muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}</span>
          {muted ? 'Unmute' : 'Mute'}
        </button>
        <button type="button" aria-pressed={paused} onClick={togglePause}>
          <span className="voice-stage-btn">{paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}</span>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" aria-pressed={historyOpen} onClick={() => setHistoryOpen((v) => !v)}>
          <span className="voice-stage-btn"><History aria-hidden="true" /></span>
          History
        </button>
        <button
          type="button"
          onClick={() => {
            stop();
            onClose();
            onType?.();
          }}
        >
          <span className="voice-stage-btn"><Keyboard aria-hidden="true" /></span>
          Type
        </button>
        <button type="button" className="is-end" onClick={end}>
          <span className="voice-stage-btn"><PhoneOff aria-hidden="true" /></span>
          End
        </button>
      </nav>

      {historyOpen && (
        <aside className="voice-history" aria-label="Voice history">
          <div className="voice-history-head">
            <strong>History</strong>
            <button type="button" aria-label="Close history" onClick={() => setHistoryOpen(false)}>
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="voice-history-lines" ref={linesRef} onScroll={onTranscriptScroll}>
            {lines.length
              ? lines.map((l, i) => (
                  <p key={i}><strong>{l.who}:</strong> {l.text}</p>
                ))
              : <p className="voice-history-empty">Nothing said yet.</p>}
          </div>
          {!pinned && lines.length > 0 && (
            <button
              type="button"
              className="voice-history-latest"
              onClick={() => {
                setPinnedBoth(true);
                scrollToLatest(true);
              }}
            >
              <ArrowDown aria-hidden="true" /> Latest
            </button>
          )}
        </aside>
      )}
    </div>
  );
}
