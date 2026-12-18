'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Calculator, Check, ChevronDown, CircleAlert, CircleHelp, ClipboardCopy, Command, Download, Ear, GitCompareArrows, History, Info, Settings, ListChecks, Moon, Plus, ScanSearch, Search, ShieldAlert, ShieldCheck, Sparkles, Square, Sun, X, Menu, PanelLeft, Mic, Folder, Pin, Clock3, Layers, FileText, Presentation, MessageSquareText, ArrowUp, ChevronRight } from 'lucide-react';
import { FoxVideoAvatar } from '@/components/FoxVideoAvatar';
import { LiveVoicePanel } from '@/components/LiveVoicePanel';
import { FOX_TAIL_BG } from '@/lib/foxTailBg';
import type { AvatarState } from '@/components/AletheiaAvatar';
import { ApiKeySettings } from '@/components/ApiKeySettings';
import { ModelPicker, type ProviderKeyStatus } from '@/components/ModelPicker';
import { PRECISION_VERDICT_LABELS, type AtomicClaimReport } from '@/lib/precision';
import { SAMPLE_DRAFT, buildCleanedDraft, riskOrderedClaims, saferLine, splitDraftClaims, verdictCounts } from '@/lib/presend';
import type { ByoProvider, Depth, ModelOption, ModelsConfigResponse, SearchFilters, SourceItem, Thread, Turn } from '@/lib/types';
const STORAGE_KEY='aletheia.threads.v1'; const MODEL_STORAGE_KEY='aletheia.model.v1';
const BYO_KEYS_STORAGE_KEY='aletheia.byo-keys.v1'; const BYO_TAVILY_KEY_STORAGE_KEY='aletheia.byo-search-key.v1';
const CLOUDFLARE_ACCOUNT_STORAGE_KEY='aletheia.cloudflare-account.v1';
const FALLBACK_MODELS:ModelOption[]=[{id:'free:auto',label:'Free stack / auto rotation',provider:'free',available:false,free:true},{id:'extractive:live',label:'Extractive (Live Web Sources, No LLM)',provider:'extractive',available:true}];
function providerOfModel(id:string):ByoProvider|'free'|'extractive'|null{const p=id.split(':')[0];if(p==='free'||p==='extractive')return p;return ['groq','gemini','zai','cloudflare','openrouter','anthropic','llama'].includes(p)?p as ByoProvider:null;}
function loadByoKeys():Partial<Record<ByoProvider,string>>{try{const parsed=JSON.parse(localStorage.getItem(BYO_KEYS_STORAGE_KEY)??'{}') as Record<string,unknown>;const out:Partial<Record<ByoProvider,string>>={};for(const[k,v]of Object.entries(parsed))if(typeof v==='string'&&v.trim().length>=10)out[k as ByoProvider]=v.trim();return out;}catch{return{};}}
function createId(){return typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(36).slice(2,10)}`;}
function relativeDate(ts:number){const m=Math.floor((Date.now()-ts)/60000);if(m<1)return'Just now';if(m<60)return`${m}m ago`;const h=Math.floor(m/60);return h<24?`${h}h ago`:`${Math.floor(h/24)}d ago`;}
function sampleClaim(partial:Partial<AtomicClaimReport>&Pick<AtomicClaimReport,'claim_id'|'claim_text'|'verdict'>):AtomicClaimReport{return{input_span:{start:0,end:partial.claim_text.length,text:partial.claim_text},preserved_conditions:[],protected_slots:[],claim_scope:{jurisdiction_iso:null,time_start:null,time_end:null,population_cohort:null,conditions:[],epistemic_status:'UNSPECIFIED'},abstention_reason:null,independent_evidence_count:1,independent_primary_count:1,gate_results:[{gate_id:'SCOPE_ENVELOPE',status:'PASS',code:'OK',detail:'Scope matches the fetched proof.'}],nli_scores:{model_id:'sample',calibrated_support_prob:.9,calibrated_contradict_prob:.05,method:'deterministic-exact-quote'},unsupported_spans:[],support_ceiling_rewrite:null,support_ceiling_recheck:null,resolution_action:null,disconfirm_queries:['sample disconfirming search'],anchors:[],...partial};}
function sampleAnchor(id:string,domain:string,title:string,url:string,quote:string){return{anchor_id:id,source_domain:domain,source_title:title,source_url:url,text_fragment_url:null,wayback_snapshot_url:null,source_tier:'PRIMARY_ORIGINAL' as const,root_artifact_id:id,fetched_at:new Date().toISOString(),document_sha256:'sample',hash_scope:'fetched_excerpt_normalized' as const,exact_quote:quote,char_start:0,char_end:quote.length,pdf_page:null,normalization_mode:'EXACT_UTF8' as const,byte_verified:true,superseding_event:null};}
function sampleTurn(running=false):Turn{const claims=[
sampleClaim({claim_id:'s1',claim_text:'Our market grew 40% last year and every customer now saves money.',verdict:'PARTIAL_OVERCLAIM',unsupported_spans:[{start:0,end:32,text:'Our market grew 40% last year',issue_code:'SCOPE_BREACH'}],gate_results:[{gate_id:'SCOPE_ENVELOPE',status:'VETO',code:'SCOPE_BREACH',detail:'The proof is a 2019 survey of 50 users in Delhi. The draft widens it to the whole market, last year, every customer.'}],support_ceiling_rewrite:'In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.',anchors:[sampleAnchor('a1','example.org','SAMPLE survey record','https://example.org/survey','In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.')]}),
sampleClaim({claim_id:'s2',claim_text:'Einstein won the Nobel Prize for relativity.',verdict:'REFUTED',unsupported_spans:[{start:24,end:42,text:'for relativity',issue_code:'EPISTEMIC_OVERCLAIM'}],gate_results:[{gate_id:'QUOTE_ANCHOR',status:'VETO',code:'CONTRADICTED',detail:'The Nobel record names the photoelectric effect, not relativity.'}],support_ceiling_rewrite:'Einstein won the Nobel Prize for the photoelectric effect.',anchors:[sampleAnchor('a2','nobelprize.org','SAMPLE Nobel record','https://www.nobelprize.org/prizes/physics/1921/einstein/facts/','for his discovery of the law of the photoelectric effect')]}),
sampleClaim({claim_id:'s3',claim_text:'In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time.',verdict:'SUPPORTED'})];
return{id:'sample-turn',query:SAMPLE_DRAFT,kind:'paste',depth:'checked',status:running?'searching':'completed',intent:'research',rewrittenQueries:[],sources:[{index:1,url:'https://example.org/survey',domain:'example.org',title:'SAMPLE survey record',snippet:'Sample source',excerpt:claims[0].anchors[0].exact_quote,kind:'Primary'}],answer:'',followups:[],mode:'llm',feedback:null,createdAt:Date.now(),sourcesUsed:1,pipeline:running?{stage:'searching',detail:'hunting-disconfirming',message:'Hunting disconfirming evidence',queryCount:3,candidates:8,sourcesUsed:4,verified:4,claimCount:3}:undefined,precisionReport:running?undefined:{report_id:'sample',input_sha256:'sample',created_at:new Date().toISOString(),schema_version:'verification-report.v1-typescript',claims}};}
function HighlightedClaim({claim}:{claim:AtomicClaimReport}){const spans=claim.unsupported_spans.filter(s=>claim.claim_text.includes(s.text));if(!spans.length)return<>{claim.claim_text}</>;const parts:React.ReactNode[]=[];let rest=claim.claim_text;let key=0;for(const span of spans){const idx=rest.indexOf(span.text);if(idx<0)continue;if(idx>0)parts.push(<span key={key++}>{rest.slice(0,idx)}</span>);parts.push(<mark key={key++} className="desk-mark">{span.text}</mark>);rest=rest.slice(idx+span.text.length);}if(rest)parts.push(<span key={key++}>{rest}</span>);return<>{parts}</>;}
export default function HomePage(){
const[draft,setDraft]=useState('');const[isSampleDraft,setIsSampleDraft]=useState(false);
const[splitPreview,setSplitPreview]=useState<string[]|null>(null);const[selectedClaims,setSelectedClaims]=useState<Set<number>>(new Set());
const[turn,setTurn]=useState<Turn|null>(null);const[threads,setThreads]=useState<Thread[]>([]);const[storageReady,setStorageReady]=useState(false);
const[isStreaming,setIsStreaming]=useState(false);const[depth,setDepth]=useState<Depth>('checked');
const[filters,setFilters]=useState<SearchFilters>({officialOnly:false,pastYear:false});
const[models,setModels]=useState<ModelOption[]>(FALLBACK_MODELS);const[modelsKnown,setModelsKnown]=useState(false);
const[selectedModel,setSelectedModel]=useState('free:auto');const[byoKeys,setByoKeys]=useState<Partial<Record<ByoProvider,string>>>({});
const[byoTavilyKey,setByoTavilyKey]=useState('');const[cloudflareAccountId,setCloudflareAccountId]=useState('');
const[hasFreeStack,setHasFreeStack]=useState<boolean|null>(null);const[hasSharedGroqKey,setHasSharedGroqKey]=useState<boolean|null>(null);
const[drawer,setDrawer]=useState<'past'|'proof'|'expand'|'about'|null>(null);const[keysOpen,setKeysOpen]=useState(false);
const[proofClaim,setProofClaim]=useState<AtomicClaimReport|null>(null);const[theme,setTheme]=useState<'light'|'dark'>('light');
const[voiceOpen,setVoiceOpen]=useState(false);const[voiceSample,setVoiceSample]=useState(false);const[voiceStatus,setVoiceStatus]=useState<'idle'|'connecting'|'listening'|'thinking'|'speaking'|'muted'|'paused'|'error'>('idle');const speaking=voiceStatus==='speaking';const[typing,setTyping]=useState(false);
const[focused,setFocused]=useState(false);const[foxHovered,setFoxHovered]=useState(false);const[foxDetailOpen,setFoxDetailOpen]=useState(false);const[notice,setNotice]=useState<string|null>(null);
const[sidebarOpen,setSidebarOpen]=useState(false);const[sidebarCollapsed,setSidebarCollapsed]=useState(false);const toggleSidebar=()=>{if(window.innerWidth<=900)setSidebarOpen(v=>!v);else setSidebarCollapsed(v=>!v);};const[sectionsOpen,setSectionsOpen]=useState({pinned:true,recents:true,projects:true});const[askText,setAskText]=useState('');const[askReply,setAskReply]=useState('');const[askBusy,setAskBusy]=useState(false);
const abortRef=useRef<AbortController|null>(null);const typingTimer=useRef<number|null>(null);
useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)??'[]') as Thread[];if(Array.isArray(saved))setThreads(saved);setByoKeys(loadByoKeys());const tav=JSON.parse(localStorage.getItem(BYO_TAVILY_KEY_STORAGE_KEY)??'""') as unknown;if(typeof tav==='string')setByoTavilyKey(tav);setCloudflareAccountId(localStorage.getItem(CLOUDFLARE_ACCOUNT_STORAGE_KEY)??'');}catch{}setStorageReady(true);setTheme(document.documentElement.dataset.theme==='dark'?'dark':'light');
const params=new URLSearchParams(window.location.search);if(params.get('voice')==='1')setVoiceOpen(true);if(params.get('voice')==='sample'){setVoiceSample(true);setVoiceOpen(true);}if(params.get('about')==='1')setDrawer('about');if(params.get('sample')==='1'){setDraft(SAMPLE_DRAFT);setIsSampleDraft(true);setTurn(sampleTurn(false));}if(params.get('sample-running')==='1'){setDraft(SAMPLE_DRAFT);setIsSampleDraft(true);setTurn(sampleTurn(true));setIsStreaming(true);}
fetch('/api/models').then(r=>r.ok?r.json():null).then((data:ModelsConfigResponse|null)=>{if(!data?.models)return;setModels(data.models);setModelsKnown(true);setHasFreeStack(Boolean(data.freeProviders?.length));setHasSharedGroqKey(Boolean(data.hasSharedGroqKey??data.hasGroqKey));const savedModel=localStorage.getItem(MODEL_STORAGE_KEY);const opt=data.models.find(m=>m.id===savedModel);setSelectedModel(opt?.available&&savedModel?savedModel:data.defaultModel);}).catch(()=>{setHasFreeStack(false);setHasSharedGroqKey(false);});},[]);
useEffect(()=>{if(storageReady)try{localStorage.setItem(STORAGE_KEY,JSON.stringify(threads.slice(0,40)));}catch{}},[threads,storageReady]);
useEffect(()=>{if(storageReady)try{localStorage.setItem(BYO_KEYS_STORAGE_KEY,JSON.stringify(byoKeys));}catch{}},[byoKeys,storageReady]);
useEffect(()=>{if(storageReady)try{localStorage.setItem(BYO_TAVILY_KEY_STORAGE_KEY,JSON.stringify(byoTavilyKey));}catch{}},[byoTavilyKey,storageReady]);
useEffect(()=>{if(storageReady)try{localStorage.setItem(CLOUDFLARE_ACCOUNT_STORAGE_KEY,cloudflareAccountId);}catch{}},[cloudflareAccountId,storageReady]);
useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){setDrawer(null);setKeysOpen(false);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[]);
const effectiveModels=useMemo(()=>models.map(m=>{const p=providerOfModel(m.id);const byo=p&&p!=='free'&&p!=='extractive'?Boolean(byoKeys[p])&&(p!=='cloudflare'||Boolean(cloudflareAccountId)):false;return{...m,available:m.available||byo};}),[models,byoKeys,cloudflareAccountId]);
const providerKeyStatus=useMemo<Record<ByoProvider,ProviderKeyStatus>>(()=>{const out={} as Record<ByoProvider,ProviderKeyStatus>;for(const p of['groq','gemini','zai','cloudflare','openrouter','anthropic','llama']as ByoProvider[])out[p]=byoKeys[p]&&(p!=='cloudflare'||cloudflareAccountId)?'yours':models.some(m=>providerOfModel(m.id)===p&&m.available)?'server':'none';return out;},[byoKeys,models,cloudflareAccountId]);
const claims=turn?.precisionReport?.claims??[];const ordered=useMemo(()=>riskOrderedClaims(claims),[claims]);
const risky=ordered.filter(c=>c.verdict!=='SUPPORTED');const supported=ordered.filter(c=>c.verdict==='SUPPORTED');
const counts=verdictCounts(claims);const running=Boolean(turn&&turn.status!=='completed'&&turn.status!=='error');
const avatarState:AvatarState=(()=>{if(speaking)return'speaking';if(running)return turn?.pipeline?.stage==='reading'||turn?.status==='streaming'?'checking':depth==='deep'?'deep':'searching';if(voiceStatus==='listening'||voiceStatus==='connecting'||voiceStatus==='thinking')return'listening';if(voiceStatus==='muted'||voiceStatus==='paused')return'attentive';if(typing)return'listening';if(focused)return'attentive';if(!turn)return'idle';if(turn.status==='error')return'error';if(claims.length){if(claims.some(c=>c.verdict==='REFUTED'||c.verdict==='CONFLICTING_PRIMARIES'||c.verdict==='UNVERIFIABLE'))return'notfound';if(claims.some(c=>c.verdict==='PARTIAL_OVERCLAIM'))return'weak';return'verified';}return'idle';})();
const statusMeta=(()=>{const detail=running?turn?.pipeline?.detail:undefined;
if(detail==='splitting-claims')return{label:'Splitting claims',Icon:ListChecks};
if(detail==='searching-live')return{label:`Searching live sources${turn?.pipeline?.queryCount?` · ${turn.pipeline.queryCount} queries`:''}`,Icon:Search};
if(detail==='fetching-pages')return{label:`Fetching pages${turn?.pipeline?.candidates?` · ${turn.pipeline.sourcesUsed}/${turn.pipeline.candidates}`:''}`,Icon:Download};
if(detail==='hunting-disconfirming')return{label:'Hunting disconfirming evidence',Icon:ShieldAlert};
if(detail==='tracing-claims')return{label:`Tracing claims${turn?.pipeline?.claimCount?` · ${turn.pipeline.claimCount}`:''}`,Icon:ScanSearch};
if(detail==='comparing-sources')return{label:'Comparing sources',Icon:GitCompareArrows};
if(detail==='checking-numbers')return{label:'Checking numbers',Icon:Calculator};
if(detail==='building-proof')return{label:'Building proof',Icon:ShieldCheck};
if(detail==='rewriting-query')return{label:'Rewriting query',Icon:Command};
if(running)return{label:'Tracing proof',Icon:ScanSearch};if(speaking)return{label:'Speaking live',Icon:Mic};if(voiceStatus==='listening')return{label:'Listening live',Icon:Ear};if(voiceStatus==='thinking')return{label:'Thinking live',Icon:Ear};if(voiceStatus==='muted')return{label:'Voice muted',Icon:Mic};if(voiceStatus==='paused')return{label:'Voice paused',Icon:Mic};
if(typing)return{label:'Listening',Icon:Ear};if(foxHovered||focused)return{label:'Attentive',Icon:Ear};
if(turn?.status==='error')return{label:'That run broke',Icon:CircleAlert};
if(claims.length&&counts.refuted+counts.unverifiable>0)return{label:'Proof breaks found',Icon:CircleAlert};
if(claims.length&&counts.partial>0)return{label:'Partially proven',Icon:CircleHelp};
if(claims.length)return{label:'Verified',Icon:BadgeCheck};return{label:'Ready',Icon:Sparkles};})();
const StatusIcon=statusMeta.Icon;
const foxDetail=running?`Working now: ${statusMeta.label}. Her laptop movement is tied to this real pipeline step, never a timer.`:typing?'Listening while you type. She is reading the draft shape, not tracing proof yet.':claims.length?`Last audit: ${counts.refuted} refuted, ${counts.unverifiable} unverifiable, ${counts.partial} partial, ${counts.supported} supported.`:'Ready to inspect. Paste a draft and she traces each claim to exact proof.';
const activitySteps=['Splitting claims','Searching live sources','Fetching pages','Hunting disconfirming evidence','Tracing claims','Checking numbers','Building proof'];
const activityDone=turn?.status==='completed'?activitySteps.length:running?Math.max(0,activitySteps.findIndex(step=>statusMeta.label.startsWith(step.split(' ')[0]))):0;

const noteTyping=()=>{setTyping(true);if(typingTimer.current)window.clearTimeout(typingTimer.current);typingTimer.current=window.setTimeout(()=>setTyping(false),1800);};
const previewSplit=()=>{const parts=splitDraftClaims(draft);setSplitPreview(parts);setSelectedClaims(new Set(parts.map((_,i)=>i)));setNotice(parts.length?`${parts.length} testable claims found. Untick lines not worth checking.`:'No testable claim found yet. Paste a draft with a number, date, citation or factual line.');};
const submitAudit=useCallback(async()=>{
const chosen=splitPreview?splitPreview.filter((_,i)=>selectedClaims.has(i)):splitDraftClaims(draft);
const query=(chosen.length?chosen.join(' '):draft).trim();if(!query||isStreaming)return;
const now=Date.now();const turnId=createId();const threadId=createId();
const newTurn:Turn={id:turnId,query,kind:'paste',depth,filters,status:'rewriting',intent:'research',rewrittenQueries:[],sources:[],answer:'',followups:[],mode:selectedModel==='extractive:live'?'extractive':'llm',feedback:null,createdAt:now};
setTurn(newTurn);setNotice(null);setIsStreaming(true);const controller=new AbortController();abortRef.current=controller;const started=performance.now();
const patch=(updater:(t:Turn)=>Turn)=>setTurn(prev=>{if(!prev||prev.id!==turnId)return prev;const next=updater(prev);setThreads(all=>{const thread:Thread={id:threadId,title:`Pre-send audit: ${query.slice(0,80)}`,createdAt:now,updatedAt:Date.now(),model:selectedModel,turns:[next]};return[thread,...all.filter(t=>t.id!==threadId)];});return next;});
try{const provider=providerOfModel(selectedModel);const byoKey=provider&&provider!=='free'&&provider!=='extractive'?byoKeys[provider]:undefined;
const response=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({query,threadId,history:[],kind:'paste',depth,filters,model:selectedModel,mode:selectedModel==='extractive:live'?'extractive':'auto',...(byoKey?{byoKey}:{}),...(provider==='cloudflare'&&cloudflareAccountId?{byoCloudflareAccountId:cloudflareAccountId}:{}),...(byoTavilyKey?{byoTavilyKey}:{})})});
if(!response.ok||!response.body){let message=`Request failed (${response.status}).`;try{const j=await response.json() as{error?:string};if(j.error)message=j.error;}catch{}patch(t=>({...t,status:'error',errorMessage:message,elapsedMs:Math.round(performance.now()-started)}));return;}
const reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';
const handle=(block:string)=>{let event='message';const data:string[]=[];for(const line of block.split('\n')){if(line.startsWith('event:'))event=line.slice(6).trim();if(line.startsWith('data:'))data.push(line.slice(5).trim());}if(!data.length)return;let payload:Record<string,unknown>;try{payload=JSON.parse(data.join('\n')) as Record<string,unknown>;}catch{return;}
if(event==='pipeline')patch(t=>({...t,pipeline:payload as unknown as Turn['pipeline'],status:'searching'}));
else if(event==='query_rewrite')patch(t=>({...t,status:'searching',rewrittenQueries:Array.isArray(payload.queries)?payload.queries as string[]:[]}));
else if(event==='sources')patch(t=>({...t,status:'reading',sources:Array.isArray(payload.sources)?payload.sources as SourceItem[]:[],sourcesUsed:typeof payload.sourcesUsed==='number'?payload.sourcesUsed:t.sourcesUsed}));
else if(event==='claims')patch(t=>({...t,claims:payload.claims as Turn['claims'],claimsCapped:Boolean(payload.claimsCapped),precisionReport:payload.precisionReport as Turn['precisionReport']}));
else if(event==='precision')patch(t=>({...t,precisionReport:payload.precisionReport as Turn['precisionReport']}));
else if(event==='delta')patch(t=>({...t,status:'streaming',answer:t.answer+(typeof payload.text==='string'?payload.text:'')}));
else if(event==='status')patch(t=>({...t,statusNote:typeof payload.message==='string'?payload.message:t.statusNote}));
else if(event==='done')patch(t=>({...t,status:'completed',modelUsed:typeof payload.model==='string'?payload.model:undefined,sourcesUsed:typeof payload.sourcesUsed==='number'?payload.sourcesUsed:t.sourcesUsed,elapsedMs:Math.round(performance.now()-started)}));
else if(event==='error')patch(t=>({...t,status:'error',errorMessage:typeof payload.message==='string'?payload.message:'Streaming failed.'}));};
while(true){const{done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const blocks=buffer.split('\n\n');buffer=blocks.pop()??'';blocks.forEach(b=>{if(b.trim())handle(b);});}
if(buffer.trim())handle(buffer);
}catch(err){patch(t=>({...t,status:'error',errorMessage:(err as Error)?.name==='AbortError'?'Audit stopped.':err instanceof Error?err.message:'Network error.'}));}
finally{abortRef.current=null;setIsStreaming(false);}
},[draft,splitPreview,selectedClaims,isStreaming,depth,filters,selectedModel,byoKeys,cloudflareAccountId,byoTavilyKey]);
const askAboutProof=async()=>{if(!proofClaim||!askText.trim()||askBusy)return;setAskBusy(true);setAskReply('');
try{const provider=providerOfModel(selectedModel);const byoKey=provider&&provider!=='free'&&provider!=='extractive'?byoKeys[provider]:undefined;
const query=`About this traced proof only. Claim: ${proofClaim.claim_text} Verdict: ${proofClaim.verdict}. Safer line: ${saferLine(proofClaim)}. Question: ${askText.trim()}`;
const response=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,history:[],kind:'ask',depth:'quick',filters,model:selectedModel,mode:selectedModel==='extractive:live'?'extractive':'auto',...(byoKey?{byoKey}:{}),...(byoTavilyKey?{byoTavilyKey}:{})})});
if(!response.ok||!response.body){setAskReply('That question could not run. Check Keys and Settings.');return;}
const reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';
while(true){const{done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const blocks=buffer.split('\n\n');buffer=blocks.pop()??'';
for(const block of blocks){if(!block.includes('event: delta'))continue;const line=block.split('\n').find(l=>l.startsWith('data:'));if(!line)continue;try{const p=JSON.parse(line.slice(5)) as{text?:string};if(p.text)setAskReply(prev=>prev+p.text);}catch{}}}
}catch{setAskReply('That question could not run. Try again.');}finally{setAskBusy(false);}};
const copyText=async(text:string,label:string)=>{try{await navigator.clipboard.writeText(text);setNotice(`${label} copied.`);}catch{setNotice('Copy failed in this browser. Select the text and copy it manually.');}};
const newAudit=()=>{abortRef.current?.abort();setDraft('');setIsSampleDraft(false);setSplitPreview(null);setTurn(null);setNotice(null);setDrawer(null);window.scrollTo({top:0,behavior:'smooth'});};
const toggleTheme=()=>{const next=theme==='dark'?'light':'dark';setTheme(next);document.documentElement.dataset.theme=next;try{localStorage.setItem('aletheia.theme.v1',next);}catch{}};
const pastAudits=threads.flatMap(thread=>thread.turns.filter(t=>t.kind==='paste').map(t=>({thread,turn:t}))).slice(0,30);
return(<div className={`desk-shell nexora-shell ${sidebarCollapsed?'is-collapsed':''}`}>
<button type="button" className="nexora-mobile-bar" aria-label="Open navigation" aria-expanded={sidebarOpen} onClick={()=>setSidebarOpen(true)}><Menu aria-hidden="true"/><span>ALETHEIA</span><span className="nexora-mobile-status">{statusMeta.label}</span></button>
{sidebarOpen&&<button type="button" className="nexora-scrim" aria-label="Close navigation" onClick={()=>setSidebarOpen(false)}/>}
<aside className={`nexora-sidebar ${sidebarOpen?'is-open':''} ${sidebarCollapsed?'is-collapsed':''}`} aria-label="Aletheia navigation">
<div className="nexora-side-head"><button type="button" className="nexora-wordmark" onClick={()=>{newAudit();setSidebarOpen(false);}}><span className="nexora-label">ALETHEIA</span></button><button type="button" className="desk-icon-btn" aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!sidebarCollapsed} title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} onClick={toggleSidebar}><PanelLeft aria-hidden="true"/></button></div>
<button type="button" className="nexora-new" title="New audit" onClick={()=>{newAudit();setSidebarOpen(false);}}><Plus aria-hidden="true"/><span className="nexora-label">New audit</span></button>
<nav className="nexora-nav" aria-label="Tools">
<button type="button" title="Live voice" onClick={()=>setVoiceOpen(true)}><Mic aria-hidden="true"/><span className="nexora-label">Live voice</span> <span className="nexora-state">{voiceStatus==='idle'?'Talk':voiceStatus}</span></button>
<button type="button" title="Proof tools" onClick={()=>{if(risky[0]){setProofClaim(risky[0]);setDrawer('proof');}else setNotice('Audit a draft first. Proof tools open on the riskiest line.');setSidebarOpen(false);}}><ShieldCheck aria-hidden="true"/><span className="nexora-label">Proof tools</span></button>
<button type="button" title="About" onClick={()=>{setDrawer('about');setSidebarOpen(false);}}><Info aria-hidden="true"/><span className="nexora-label">About</span></button>
</nav>
<div className="nexora-sections">
<section><button type="button" className="nexora-section-head" aria-expanded={sectionsOpen.pinned} title="Pinned audits" onClick={()=>setSectionsOpen(v=>({...v,pinned:!v.pinned}))}><Pin aria-hidden="true"/><span className="nexora-label">Pinned audits</span> {sectionsOpen.pinned?<ChevronDown aria-hidden="true"/>:<ChevronRight aria-hidden="true"/>}</button>
{sectionsOpen.pinned&&<button type="button" className="nexora-history-row" onClick={()=>{setDraft(SAMPLE_DRAFT);setIsSampleDraft(true);setTurn(sampleTurn(false));setSidebarOpen(false);}}><strong>SAMPLE audit</strong><span>Risk feed preview</span></button>}</section>
<section><button type="button" className="nexora-section-head" aria-expanded={sectionsOpen.recents} title="Recents" onClick={()=>setSectionsOpen(v=>({...v,recents:!v.recents}))}><Clock3 aria-hidden="true"/><span className="nexora-label">Recents</span> {sectionsOpen.recents?<ChevronDown aria-hidden="true"/>:<ChevronRight aria-hidden="true"/>}</button>
{sectionsOpen.recents&&(pastAudits.length?pastAudits.slice(0,6).map(({thread,turn:past})=><button key={past.id} type="button" className="nexora-history-row" onClick={()=>{setTurn(past);setDraft(past.query);setIsSampleDraft(false);setSplitPreview(null);setSidebarOpen(false);}}><strong>{thread.title.replace(/^Pre-send audit: /,'')}</strong><span>{relativeDate(past.createdAt)} · {past.precisionReport?.claims.length??0} claims</span></button>):<p className="nexora-empty">No past audits yet</p>)}</section>
<section><button type="button" className="nexora-section-head" aria-expanded={sectionsOpen.projects} title="Projects" onClick={()=>setSectionsOpen(v=>({...v,projects:!v.projects}))}><Layers aria-hidden="true"/><span className="nexora-label">Projects</span> {sectionsOpen.projects?<ChevronDown aria-hidden="true"/>:<ChevronRight aria-hidden="true"/>}</button>
{sectionsOpen.projects&&<div className="nexora-projects">
<button type="button" title="Drafts" onClick={()=>setDrawer('past')}><FileText aria-hidden="true"/><span className="nexora-label">Drafts</span> <span className="nexora-state">{pastAudits.length}</span></button>
<button type="button" title="Decks" onClick={()=>setNotice('Decks folder is ready. Paste deck text to audit it here.')}><Presentation aria-hidden="true"/><span className="nexora-label">Decks</span> <span className="nexora-state">0</span></button>
<button type="button" title="Posts" onClick={()=>setNotice('Posts folder is ready. Paste post text to audit it here.')}><MessageSquareText aria-hidden="true"/><span className="nexora-label">Posts</span> <span className="nexora-state">0</span></button>
</div>}</section>
</div>
<div className="nexora-profile">
<button type="button" className="nexora-profile-main" aria-expanded={foxDetailOpen} aria-label="Aletheia status detail" onClick={()=>setFoxDetailOpen(v=>!v)}><span className="nexora-fox"><FoxVideoAvatar state={avatarState} size={42} onHoverChange={setFoxHovered}/></span><span><strong>Aletheia</strong><small aria-live="polite"><StatusIcon aria-hidden="true"/> {statusMeta.label}</small></span></button>
<button type="button" className="nexora-keys-pill" title="Keys" onClick={()=>setKeysOpen(true)}><Settings aria-hidden="true"/><span className="nexora-label">Keys</span></button>
<button type="button" className="desk-icon-btn" onClick={toggleTheme} aria-label={theme==='dark'?'Use light theme':'Use dark theme'}>{theme==='dark'?<Sun aria-hidden="true"/>:<Moon aria-hidden="true"/>}</button>
{(foxDetailOpen||foxHovered)&&<p className="nexora-fox-detail">{foxDetail}</p>}
</div>
</aside>
<main className="desk-main"><div className="fox-theme-bg" aria-hidden="true"><img src={FOX_TAIL_BG} alt=""/></div>
<section className="desk-work" aria-label="Pre-send audit workspace">
<div className="nexora-hero">
<p className="micro-label desk-eyebrow">Proof before your name goes on it</p>
<h1 className="desk-headline">Check a draft before you put your name on it.</h1>
<p className="desk-sub">Paste an AI draft, deck text, memo, post or assignment. Aletheia traces each claim to proof, shows exact lines that break, and gives safer lines you can defend.</p></div>
<div className="desk-composer">
<div className="desk-composer-head"><label htmlFor="draft-input">Draft to audit</label><span>{isSampleDraft?'SAMPLE draft':`${draft.trim().length} characters`}</span></div>
<textarea id="draft-input" value={draft} rows={7} placeholder="Paste text you are about to send, publish or submit..." onChange={e=>{setDraft(e.target.value);setIsSampleDraft(false);setSplitPreview(null);noteTyping();}} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}/>
<div className="desk-controls" aria-label="Audit controls">
<div className="desk-segment" role="group" aria-label="Depth">{(['quick','checked','deep']as Depth[]).map(d=><button key={d} type="button" aria-pressed={depth===d} onClick={()=>setDepth(d)}>{d[0].toUpperCase()+d.slice(1)}</button>)}</div>
<button type="button" className="desk-chip" aria-pressed={filters.officialOnly} onClick={()=>setFilters({...filters,officialOnly:!filters.officialOnly})}>Official only</button>
<button type="button" className="desk-chip" aria-pressed={filters.pastYear} onClick={()=>setFilters({...filters,pastYear:!filters.pastYear})}>Past year</button>
<ModelPicker models={effectiveModels} selectedModel={selectedModel} onModelChange={id=>{setSelectedModel(id);try{localStorage.setItem(MODEL_STORAGE_KEY,id);}catch{}}} disabled={isStreaming} providerKeyStatus={providerKeyStatus} availabilityKnown={modelsKnown}/>
<button type="button" className="desk-chip" title="Live voice" onClick={()=>setVoiceOpen(true)}><Mic aria-hidden="true"/> Live voice</button>
</div>
<div className="desk-composer-actions">
<button type="button" className="desk-btn" onClick={()=>{setDraft(SAMPLE_DRAFT);setIsSampleDraft(true);setSplitPreview(null);setNotice('SAMPLE draft loaded. Split it, then audit it.');}}>Load sample</button>
<button type="button" className="desk-btn" disabled={!draft.trim()||isStreaming} onClick={previewSplit}>Split &amp; preview claims</button>
{isStreaming?<button type="button" className="desk-primary" onClick={()=>abortRef.current?.abort()}><Square aria-hidden="true"/> Stop audit</button>:<button type="button" className="desk-primary" disabled={!draft.trim()} onClick={()=>void submitAudit()}><ArrowUp aria-hidden="true"/> Audit</button>}
</div>{notice&&<p className="desk-notice" role="status">{notice}</p>}</div>
{splitPreview&&<section className="desk-split" aria-label="Claims preview">
<div className="desk-section-head"><h2>Claims to trace</h2><span>{selectedClaims.size}/{splitPreview.length} selected</span></div>
{splitPreview.map((claim,i)=><label key={`${claim}-${i}`} className="desk-claim-check"><input type="checkbox" checked={selectedClaims.has(i)} onChange={()=>setSelectedClaims(prev=>{const next=new Set(prev);if(next.has(i))next.delete(i);else next.add(i);return next;})}/><span><strong>Claim {i+1}</strong>{claim}</span></label>)}
</section>}
{turn&&running&&<section className="desk-running" aria-label="Audit running" aria-live="polite">
<div className="desk-section-head"><h2>{turn.id==='sample-turn'?'SAMPLE audit running':'Audit running'}</h2><span>{statusMeta.label}</span></div>
<ol className="desk-ledger">{activitySteps.map((step,i)=><li key={step} className={i===activityDone?'is-active':i<activityDone?'is-done':''}><span className="state-tick" aria-hidden="true"/>{step}</li>)}</ol>
<p>Movement and status follow real pipeline events only. Nothing here is a timed script.</p></section>}
{turn?.status==='error'&&<section className="desk-error" role="alert"><h2>Audit did not finish</h2><p>{turn.errorMessage??'Unknown error.'}</p><button type="button" className="desk-btn" onClick={()=>setKeysOpen(true)}>Check keys &amp; settings</button></section>}
{turn?.status==='completed'&&claims.length>0&&<section className="desk-results" aria-label="Audit verdicts">
<div className="desk-summary"><div><p className="micro-label">{turn.id==='sample-turn'?'SAMPLE verdict':'Verdict'}</p>
<h2>{risky.length?`${risky.length} line${risky.length===1?'':'s'} need work before sending`:'Every checked line holds up'}</h2>
<div className="desk-summary-pills" aria-label="Verdict summary"><span>{counts.refuted} refuted</span><span>{counts.unverifiable} unverifiable</span><span>{counts.partial} partial</span><span>{counts.supported} supported</span></div><p className="desk-summary-note">Fix refuted first. Unverifiable lines have no primary proof, remove or verify them. Partial lines need the safer wording.</p></div></div>
{risky.map(claim=>{const breakpoint=claim.gate_results.find(g=>g.status==='VETO')??claim.gate_results.find(g=>g.status==='WARN');return(
<article key={claim.claim_id} className="desk-verdict-card">
<div className="desk-verdict-head"><span className={`desk-verdict desk-verdict-${claim.verdict.toLowerCase()}`}>{PRECISION_VERDICT_LABELS[claim.verdict]}</span>
<button type="button" className="desk-btn" onClick={()=>{setProofClaim(claim);setAskReply('');setDrawer('proof');}}>See proof</button></div>
<p className="desk-claim-text"><HighlightedClaim claim={claim}/></p>
<div className="desk-breakpoint"><span>Annotation · where proof breaks</span><p>{breakpoint?.detail??claim.resolution_action??'Proof does not carry this line as written.'}</p>{claim.unsupported_spans[0]&&<p className="desk-annotation-note">Marked span: “{claim.unsupported_spans[0].text}”</p>}</div>
{claim.support_ceiling_rewrite?<div className="desk-safer"><span>Safer line</span><p>{claim.support_ceiling_rewrite}</p>
<button type="button" className="desk-btn" onClick={()=>void copyText(claim.support_ceiling_rewrite!,'Safe line')}><Check aria-hidden="true"/> Copy safe line</button></div>
:<div className="desk-safer desk-safer-remove"><span>Action</span><p>No primary proof carries this line. Remove it before sending, or verify it against a primary source.</p>
<button type="button" className="desk-btn" onClick={()=>{setDraft(buildCleanedDraft(draft||turn.query,[claim]));setNotice('Line removed from draft.');}}><Check aria-hidden="true"/> Remove line</button></div>}
</article>);})}
{supported.length>0&&<details className="desk-supported"><summary>{supported.length} claim{supported.length===1?' holds':'s hold'} up <ChevronDown aria-hidden="true"/></summary>
{supported.map(claim=><div key={claim.claim_id} className="desk-supported-row"><BadgeCheck aria-hidden="true"/><p>{claim.claim_text}</p><button type="button" className="desk-btn" onClick={()=>{setProofClaim(claim);setDrawer('proof');}}>Proof</button></div>)}
</details>}
<div className="desk-sticky-bar"><button type="button" className="desk-btn" onClick={()=>setDrawer('expand')}>Expand draft</button><button type="button" className="desk-primary" onClick={()=>void copyText(buildCleanedDraft(turn.query,claims),'Cleaned draft')}><ClipboardCopy aria-hidden="true"/> Copy cleaned draft</button></div>
</section>}
{turn?.status==='completed'&&claims.length===0&&<section className="desk-error"><h2>No claim verdict returned</h2><p>The run finished without precision claims. Try Checked depth, or paste a shorter draft with factual lines.</p></section>}
</section>
</main><LiveVoicePanel open={voiceOpen} sample={voiceSample} onClose={()=>{setVoiceOpen(false);setVoiceSample(false);}} onType={()=>{window.setTimeout(()=>document.getElementById('draft-input')?.focus(),60);}} onStatus={setVoiceStatus}/>
{drawer&&<div className="desk-drawer-wrap" role="dialog" aria-modal="true" aria-label={drawer==='past'?'Past audits':drawer==='expand'?'Before and after draft':drawer==='about'?'About Aletheia':'Proof and ask'}>
<button type="button" className="desk-scrim" aria-label="Close drawer" onClick={()=>setDrawer(null)}/>
<aside className="desk-drawer"><div className="desk-drawer-head"><h2>{drawer==='past'?'Past audits':drawer==='expand'?'Before / after':drawer==='about'?'About':'Proof & ask'}</h2>
<button type="button" className="desk-icon-btn" aria-label="Close" onClick={()=>setDrawer(null)}><X aria-hidden="true"/></button></div>
{drawer==='about'&&<div className="desk-drawer-body desk-about-body">
<p className="desk-about-builder">Built by Kartikey Singh</p>
<p>Proof tracing only. Doksim reads people, Verity blocks attacks, Aletheia stops broken claims before they ship.</p>
<h3>What Aletheia does</h3>
<p>Paste a draft before you send, publish or submit it. Aletheia traces each claim to exact proof, marks where proof breaks, and gives a safer line you can defend.</p>
<h3>Honest limits</h3>
<p>When no primary proof is fetched, the line is marked unverifiable. It never invents a citation to make a draft look safe.</p>
</div>}
{drawer==='past'&&<div className="desk-drawer-body">
{pastAudits.length===0?<p className="desk-empty">No past audits yet. Audit a draft and it will stay here in this browser.</p>:pastAudits.map(({thread,turn:past})=>
<button key={past.id} type="button" className="desk-past-row" onClick={()=>{setTurn(past);setDraft(past.query);setIsSampleDraft(false);setSplitPreview(null);setDrawer(null);}}>
<strong>{thread.title.replace(/^Pre-send audit: /,'')}</strong><span>{relativeDate(past.createdAt)} · {past.precisionReport?.claims.length??0} claims</span></button>)}
</div>}
{drawer==='expand'&&turn&&<div className="desk-drawer-body desk-expand-body">
<div className="desk-diff-col"><h3>Before</h3><p>{turn.query}</p></div>
<div className="desk-diff-col"><h3>After</h3><p>{buildCleanedDraft(turn.query,claims)}</p></div>
<button type="button" className="desk-primary" onClick={()=>void copyText(buildCleanedDraft(turn.query,claims),'Cleaned draft')}><ClipboardCopy aria-hidden="true"/> Copy cleaned draft</button>
</div>}
{drawer==='proof'&&proofClaim&&<div className="desk-drawer-body">
<span className={`desk-verdict desk-verdict-${proofClaim.verdict.toLowerCase()}`}>{PRECISION_VERDICT_LABELS[proofClaim.verdict]}</span>
<p className="desk-claim-text"><HighlightedClaim claim={proofClaim}/></p>
<h3>Exact proof</h3>
{proofClaim.anchors.length?proofClaim.anchors.map(anchor=><article key={anchor.anchor_id} className="desk-proof-quote">
<p>“{anchor.exact_quote}”</p><span>{anchor.source_tier==='SECONDARY_SUMMARY'?'Secondary':'Primary'} · {anchor.source_domain??'source'}</span>
<a href={anchor.text_fragment_url??anchor.source_url} target="_blank" rel="noreferrer">Open exact quote</a></article>)
:<p className="desk-empty">No exact quote anchor was found. That absence is part of the verdict.</p>}
<details className="desk-gates"><summary>Raw proof gates <ChevronDown aria-hidden="true"/></summary>
{proofClaim.gate_results.map(gate=><div key={gate.gate_id+gate.code} className="desk-gate-row"><span>{gate.gate_id.replaceAll('_',' ')}</span><strong>{gate.status} · {gate.code}</strong><p>{gate.detail}</p></div>)}
</details>
<h3>Disconfirming check</h3>
<p className="desk-empty">{proofClaim.disconfirm_queries.length?`Searched against the claim: ${proofClaim.disconfirm_queries.join(' · ')}`:'No disconfirming query was recorded for this claim.'}</p>
<h3>Safer line</h3><p>{saferLine(proofClaim)}</p>
<h3>Ask about this proof</h3>
<textarea value={askText} rows={3} placeholder="Why did this line break?" onChange={e=>setAskText(e.target.value)}/>
<button type="button" className="desk-primary" disabled={!askText.trim()||askBusy} onClick={()=>void askAboutProof()}>{askBusy?'Asking...':'Ask'}</button>
{askReply&&<p className="desk-ask-reply">{askReply}</p>}
</div>}
</aside></div>}
<ApiKeySettings open={keysOpen} onClose={()=>setKeysOpen(false)} byoKeys={byoKeys}
onSave={(provider,key)=>setByoKeys(prev=>({...prev,[provider]:key}))}
onRemove={provider=>setByoKeys(prev=>{const next={...prev};delete next[provider];return next;})}
byoTavilyKey={byoTavilyKey||null} onSaveTavilyKey={setByoTavilyKey} onRemoveTavilyKey={()=>setByoTavilyKey('')}
hasSharedGroqKey={hasSharedGroqKey} hasFreeStack={hasFreeStack}
cloudflareAccountId={cloudflareAccountId} onSaveCloudflareAccountId={setCloudflareAccountId}/>
</div>);}
