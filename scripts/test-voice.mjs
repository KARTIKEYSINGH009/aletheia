const {floatToPcm16,pcm16ToFloat,liveSetup,LIVE_WS}=await import('../src/lib/liveVoice.ts');
let pass=0;const ok=(n,c)=>{if(!c)throw new Error(n);pass++;console.log('ok',n)};
ok('pcm16 extremes',floatToPcm16(new Float32Array([-1,0,1]))[0]===-32768&&floatToPcm16(new Float32Array([1]))[0]===32767);
ok('pcm roundtrip',Math.abs(pcm16ToFloat(floatToPcm16(new Float32Array([0.5])))[0]-0.5)<0.001);
ok('setup locks model audio transcription',liveSetup('gemini-4-live').model==='models/gemini-4-live'&&liveSetup('gemini-4-live').generationConfig.responseModalities[0]==='AUDIO'&&!!liveSetup('gemini-4-live').inputAudioTranscription);
ok('constrained ws',LIVE_WS.endsWith('BidiGenerateContentConstrained'));
console.log(`\n${pass} live voice tests passed.`);
