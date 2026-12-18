'use client';
import React,{useEffect,useRef,useState} from 'react';
import {Mic,Square,X} from 'lucide-react';
import {LIVE_WS,base64ToBytes,bytesToBase64,floatToPcm16,liveSetup,mergeTranscriptChunk,pcm16ToFloat} from '@/lib/liveVoice';
type Status='idle'|'connecting'|'listening'|'speaking'|'error';
export function LiveVoicePanel({open,onClose,onStatus}:{open:boolean;onClose:()=>void;onStatus:(s:Status)=>void}){
 const[status,setStatusState]=useState<Status>('idle');const[error,setError]=useState('');const[lines,setLines]=useState<{who:string;text:string}[]>([]);
 const wsRef=useRef<WebSocket|null>(null);const streamRef=useRef<MediaStream|null>(null);const inCtxRef=useRef<AudioContext|null>(null);const outCtxRef=useRef<AudioContext|null>(null);const nextTimeRef=useRef(0);const sourcesRef=useRef<AudioBufferSourceNode[]>([]);const aliveRef=useRef(false);const openTurnRef=useRef<string|null>(null);
 const setStatus=(s:Status)=>{setStatusState(s);onStatus(s);};
 const stop=()=>{aliveRef.current=false;try{wsRef.current?.close();}catch{}wsRef.current=null;streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;void inCtxRef.current?.close().catch(()=>{});inCtxRef.current=null;sourcesRef.current.forEach(s=>{try{s.stop();}catch{}});sourcesRef.current=[];void outCtxRef.current?.close().catch(()=>{});outCtxRef.current=null;setStatus('idle');};
 useEffect(()=>{if(!open)stop();return()=>{if(!open)stop();};},[open]);
 const addLine=(who:string,text:string)=>{if(!text.trim())return;const append=openTurnRef.current===who;openTurnRef.current=who;setLines(prev=>{const last=prev[prev.length-1];if(append&&last&&last.who===who)return[...prev.slice(0,-1),{who,text:mergeTranscriptChunk(last.text,text)}];return[...prev.slice(-7),{who,text:mergeTranscriptChunk('',text)}];});};
 const closeTurn=()=>{openTurnRef.current=null;};
 const play=(b64:string)=>{const ctx=outCtxRef.current;if(!ctx)return;const bytes=base64ToBytes(b64);const pcm=new Int16Array(bytes.buffer,bytes.byteOffset,Math.floor(bytes.byteLength/2));if(pcm.length<=2)return;const buf=ctx.createBuffer(1,pcm.length,24000);buf.copyToChannel(pcm16ToFloat(pcm),0);const src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination);const at=Math.max(ctx.currentTime+0.03,nextTimeRef.current);src.start(at);nextTimeRef.current=at+buf.duration;sourcesRef.current.push(src);setStatus('speaking');src.onended=()=>{sourcesRef.current=sourcesRef.current.filter(s=>s!==src);if(aliveRef.current&&sourcesRef.current.length===0)setStatus('listening');};};
 const start=async()=>{setError('');setLines([]);closeTurn();setStatus('connecting');aliveRef.current=true;try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});streamRef.current=stream;
  const res=await fetch('/api/live-token',{method:'POST'});const data=await res.json().catch(()=>({})) as {token?:string;model?:string;error?:string};if(!res.ok||!data.token||!data.model)throw new Error(data.error||'Live voice token failed.');
  const outCtx=new AudioContext({sampleRate:24000});outCtxRef.current=outCtx;nextTimeRef.current=0;
  const ws=new WebSocket(`${LIVE_WS}?access_token=${encodeURIComponent(data.token)}`);wsRef.current=ws;
  ws.onopen=()=>{ws.send(JSON.stringify({setup:liveSetup(data.model!)}));};
  ws.onmessage=async(ev)=>{try{const msg=JSON.parse(typeof ev.data==='string'?ev.data:await (ev.data as Blob).text());if(msg.setupComplete){setStatus('listening');await startMic(ws,stream);}const sc=msg.serverContent;if(!sc)return;if(sc.inputTranscription?.text)addLine('You',sc.inputTranscription.text);if(sc.outputTranscription?.text)addLine('Aletheia',sc.outputTranscription.text);for(const part of sc.modelTurn?.parts||[])if(part.inlineData?.data)play(part.inlineData.data);if(sc.turnComplete||sc.generationComplete)closeTurn();if(sc.interrupted){closeTurn();sourcesRef.current.forEach(s=>{try{s.stop();}catch{}});sourcesRef.current=[];nextTimeRef.current=0;if(aliveRef.current)setStatus('listening');}}catch{}};
  ws.onerror=()=>{if(aliveRef.current){setError('Gemini Live connection failed. Check the server key and Live model access.');setStatus('error');}};
  ws.onclose=(e)=>{if(aliveRef.current&&e.code!==1000){setError(`Gemini Live closed (${e.code}). ${e.reason||'Token or model access may have failed.'}`);setStatus('error');aliveRef.current=false;}};
 }catch(e){aliveRef.current=false;setError(e instanceof Error?e.message:'Live voice could not start.');setStatus('error');streamRef.current?.getTracks().forEach(t=>t.stop());}};
 const startMic=async(ws:WebSocket,stream:MediaStream)=>{const ctx=new AudioContext({sampleRate:16000});inCtxRef.current=ctx;const src=ctx.createMediaStreamSource(stream);const code=`class P extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('pcm',P)`;const url=URL.createObjectURL(new Blob([code],{type:'application/javascript'}));await ctx.audioWorklet.addModule(url);URL.revokeObjectURL(url);const node=new AudioWorkletNode(ctx,'pcm');node.port.onmessage=(e)=>{if(ws.readyState!==WebSocket.OPEN)return;const pcm=floatToPcm16(e.data as Float32Array);ws.send(JSON.stringify({realtimeInput:{audio:{data:bytesToBase64(new Uint8Array(pcm.buffer)),mimeType:'audio/pcm;rate=16000'}}}));};src.connect(node);};
 if(!open)return null;
 return <div className="live-voice-backdrop" role="dialog" aria-label="Live voice with Aletheia"><section className="live-voice-panel">
  <header><div><strong>Talk to Aletheia</strong><small>Real-time Gemini Live voice. No text to speech.</small></div><button type="button" aria-label="Close voice" onClick={()=>{stop();onClose();}}><X aria-hidden="true"/></button></header>
  <div className={`live-voice-orb is-${status}`} aria-hidden="true"><Mic/></div>
  <p className="live-voice-status" aria-live="polite">{status==='idle'?'Tap start and speak naturally.':status==='connecting'?'Connecting live voice...':status==='listening'?'Listening. Speak now.':status==='speaking'?'Aletheia is speaking. Interrupt anytime.':'Voice could not start.'}</p>
  {error&&<p className="live-voice-error">{error}</p>}
  <div className="live-voice-lines">{lines.length?lines.map((l,i)=><p key={i}><strong>{l.who}:</strong> {l.text}</p>):<p className="live-voice-empty">Transcript will appear here.</p>}</div>
  {status==='listening'||status==='speaking'||status==='connecting'?<button type="button" className="desk-btn live-voice-main" onClick={stop}><Square aria-hidden="true"/> Stop voice</button>:<button type="button" className="desk-btn live-voice-main" onClick={start}><Mic aria-hidden="true"/> Start live voice</button>}
 </section></div>;
}
