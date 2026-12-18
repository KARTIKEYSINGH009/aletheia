export const LIVE_WS='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
export const LIVE_SYSTEM='You are Aletheia, a warm soft gentle cute fox companion and clever proof checker built by Kartikey Singh. Speak slowly and calmly, with a soft warm tone, short natural sentences and gentle pauses. Cute and caring, never childish or babyish. Help the user think about drafts, claims and proof. Never claim you searched or verified something in this voice chat. If a claim needs proof, tell them to paste the draft in Aletheia audit. No emojis.';
export function liveSetup(model:string){return{model:`models/${model}`,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Achernar'}}}},systemInstruction:{parts:[{text:LIVE_SYSTEM}]},inputAudioTranscription:{},outputAudioTranscription:{},tools:[]};}
export function mergeTranscriptChunk(existing:string,chunk:string){const next=chunk.trim();if(!next)return existing;if(!existing)return next;if(next.startsWith(existing))return next;if(existing.startsWith(next))return existing;if(existing.endsWith(next))return existing;const sep=/^[,.;:!?%)\]]/.test(next)||/[(["']$/.test(existing)?'':' ';return `${existing}${sep}${next}`;}
export function floatToPcm16(input:Float32Array){const out=new Int16Array(input.length);for(let i=0;i<input.length;i++){const s=Math.max(-1,Math.min(1,input[i]));out[i]=s<0?s*0x8000:s*0x7fff;}return out;}
export function pcm16ToFloat(input:Int16Array){const out=new Float32Array(input.length);for(let i=0;i<input.length;i++)out[i]=input[i]/0x8000;return out;}
export function bytesToBase64(bytes:Uint8Array){let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);}
export function base64ToBytes(b64:string){const s=atob(b64);const out=new Uint8Array(s.length);for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i);return out;}
export const LIVE_OUTPUT_RATE=24000;
export const LIVE_INPUT_RATE=16000;
export const JITTER_BUFFER_SECONDS=0.18;
export const AUDIO_BLOCK_SAMPLES=1920; // 80ms at 24kHz: coalesce tiny network chunks
export function nextAudioStart(now:number,scheduledUntil:number,bufferSeconds=JITTER_BUFFER_SECONDS){
  // If playback is already queued ahead, butt the next block exactly against it.
  // Only re-buffer when the queue has drained (network jitter ate the cushion).
  return scheduledUntil>now+0.02?scheduledUntil:now+bufferSeconds;
}
export function resampleFloat(input:Float32Array,fromRate:number,toRate:number){
  if(fromRate===toRate||input.length===0)return input.slice();
  const ratio=fromRate/toRate;const outLength=Math.max(1,Math.floor(input.length/ratio));const out=new Float32Array(outLength);
  for(let i=0;i<outLength;i++){const pos=i*ratio;const lo=Math.floor(pos);const hi=Math.min(input.length-1,lo+1);const frac=pos-lo;out[i]=input[lo]*(1-frac)+input[hi]*frac;}
  return out;
}
export function concatFloat(chunks:Float32Array[]):Float32Array<ArrayBuffer>{
  const total=chunks.reduce((n,c)=>n+c.length,0);const out=new Float32Array(total);let at=0;
  for(const c of chunks){out.set(c,at);at+=c.length;}
  return out;
}
export function applyEdgeFades(samples:Float32Array<ArrayBuffer>,fadeSamples=72):Float32Array<ArrayBuffer>{
  // 3ms at 24kHz. Kills start/stop clicks without audible softening.
  const n=Math.min(fadeSamples,Math.floor(samples.length/2));
  for(let i=0;i<n;i++){const g=i/n;samples[i]*=g;samples[samples.length-1-i]*=g;}
  return samples;
}
export function isNearBottom(scrollTop:number,clientHeight:number,scrollHeight:number,threshold=56){
  return scrollHeight-(scrollTop+clientHeight)<=threshold;
}
export type VoiceBaseStatus='idle'|'connecting'|'listening'|'thinking'|'speaking'|'error';
export type VoiceDisplayStatus=VoiceBaseStatus|'muted'|'paused';
export function voiceDisplayState(base:VoiceBaseStatus,muted:boolean,paused:boolean):VoiceDisplayStatus{
  if(paused)return'paused';
  if(muted&&base!=='speaking'&&base!=='error')return'muted';
  return base;
}
export function latestSentence(text:string){
  const clean=text.trim().replace(/\s+/g,' ');
  if(!clean)return'';
  const parts=clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g);
  return parts?.length?parts[parts.length-1].trim():clean;
}
