import {VoiceRecorder,recordingError} from './voice-recorder.js';
export function mountVoiceRecorder(root,{contextProvider,onStarted,onSave,onDownload,onIndicator=()=>{}}){
  const q=id=>root.querySelector('#'+id);let saving=false,storage;try{storage=localStorage;}catch{}
  const rec=new VoiceRecorder({storage,contextProvider,onStarted,onError:()=>{},onChange:render});
  function render(){
    const active=rec.active,take=rec.take,pcm=rec.pcm;
    for(const id of ['voiceDevice','voiceChannels','voiceRate','voiceProcessing','voiceConfigure','voiceRefresh'])q(id).disabled=active||saving;
    q('voiceRecord').disabled=active||saving||!rec.prefs.configured;q('voiceStop').disabled=!['recording','arming','configuring'].includes(rec.state);
    q('voiceAdd').disabled=active||saving||!take||take.added;q('voiceDownload').disabled=active||!take;
    q('voiceStatus').textContent=rec.status;q('voiceStatus').classList.toggle('recording-active',rec.state==='recording');
    const seconds=pcm?.duration||take?.duration||0;q('voiceTime').textContent=`${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toFixed(1).padStart(4,'0')}`;
    const peak=pcm?.peak||0;q('voiceMeter').value=Math.min(1,peak);q('voicePeak').textContent=peak>=.999?'КЛИППИНГ — уменьшите входной уровень':peak?`${(20*Math.log10(peak)).toFixed(1)} dBFS`:'Входной уровень';
    const rate=pcm?.rate||take?.rate||rec.settings?.sampleRate;
    const settings=rec.settings||take?.settings||{},processing=['echoCancellation','noiseSuppression','autoGainControl'].filter(k=>settings[k]===true);
    q('voiceFormat').textContent=rate?`${rate.toLocaleString()} Hz · ${pcm?.channels||take?.channels||rec.prefs.channels} ch · WAV float32 · без сжатия${settings.channelCount?` · вход ${settings.channelCount} ch`:''}${processing.length?' · обработка браузера: '+processing.join(', '):''}`:'Частота устройства определяется при настройке';
    onIndicator(rec.state==='recording');
  }
  function devices(){
    const select=q('voiceDevice');select.replaceChildren();
    const add=(id,label)=>{const o=document.createElement('option');o.value=id;o.textContent=label;select.append(o);};
    add('default','Системное устройство записи');
    for(const [i,d] of rec.devices.entries())if(d.deviceId&&d.deviceId!=='default')add(d.deviceId,d.label||`Микрофон ${i+1}`);
    if(![...select.options].some(o=>o.value===rec.prefs.deviceId))add(rec.prefs.deviceId,'Сохранённое устройство (недоступно)');
    select.value=rec.prefs.deviceId;
  }
  const run=fn=>async()=>{try{await fn();}catch(e){rec.status=recordingError(e);}finally{render();}};
  q('voiceRefresh').onclick=run(async()=>{await rec.refresh();devices();});
  q('voiceConfigure').onclick=run(async()=>{await rec.configure();devices();if(rec.prefs.configured)q('voiceSettings').open=false;});
  q('voiceRecord').onclick=run(()=>rec.start());q('voiceStop').onclick=()=>rec.stop();
  q('voiceDevice').onchange=()=>rec.update({deviceId:q('voiceDevice').value});
  q('voiceChannels').value=rec.prefs.channels;q('voiceRate').value=rec.prefs.rate;q('voiceProcessing').checked=rec.prefs.processing;
  for(const id of ['voiceChannels','voiceRate','voiceProcessing'])q(id).onchange=()=>rec.update({channels:Number(q('voiceChannels').value),rate:Number(q('voiceRate').value),processing:q('voiceProcessing').checked});
  const filename=()=>((q('voiceName').value.trim()||'Voice_'+new Date().toISOString().replace(/[:.]/g,'-')).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\.wav$/i,'').slice(0,110)+'.wav');
  q('voiceDownload').onclick=()=>onDownload(rec.take.blob,filename());
  q('voiceAdd').onclick=run(async()=>{
    if(!rec.take||rec.active||saving)return;saving=true;render();const take=rec.take;
    try{await onSave(new File([take.blob],filename(),{type:'audio/wav'}),take,{destination:q('voiceDestination').value,track:Math.max(0,Math.min(499,Number(q('voiceTrack').value)-1||0)),offsetMs:Math.max(-2000,Math.min(2000,Number(q('voiceOffset').value)||0))});take.added=true;rec.status='Запись добавлена в проект и библиотеку. WAV можно скачать.';}
    finally{saving=false;}
  });
  const deviceChanged=()=>{if(!rec.active)q('voiceRefresh').onclick();};rec.media?.addEventListener?.('devicechange',deviceChanged);
  window.addEventListener('pagehide',()=>rec.cancel());q('voiceSettings').open=!rec.prefs.configured;devices();render();
  return {recorder:rec,open:run(async()=>{await rec.refresh();devices();})};
}
