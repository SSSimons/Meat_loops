import {RecordingPCM,MAX_RECORDING_BYTES} from './recording-pcm.js';
const modules=new WeakMap();
const release=stream=>stream?.getTracks().forEach(t=>t.stop());
const defaults={deviceId:'default',channels:1,rate:0,processing:false,configured:false};
export function recordingError(error){return ({NotAllowedError:'Доступ к микрофону запрещён. Разрешите его в настройках сайта.',NotFoundError:'Устройство записи не найдено.',NotReadableError:'Устройство занято или недоступно.',OverconstrainedError:'Устройство не поддерживает выбранные настройки.'})[error?.name]||error?.message||String(error);}
export async function browserCapture(stream,prefs,onMessage,contextProvider){
  const track=stream.getAudioTracks()[0],settings=track.getSettings(),provided=contextProvider?.();
  // Share a running transport only at the input rate. Otherwise preserve the
  // capture rate in a separate silent graph instead of resampling to the mix.
  const shared=provided&&(!settings.sampleRate||provided.sampleRate===settings.sampleRate)?provided:null;
  const context=shared||new AudioContext({latencyHint:'interactive',...(settings.sampleRate?{sampleRate:settings.sampleRate}:{})}),owned=!shared;
  let source,node;
  const cancel=()=>{source?.disconnect();node?.disconnect();if(node){node.port.onmessage=null;node.port.close();}if(owned)context.close().catch(()=>{});};
  try{
    if(!context.audioWorklet)throw new Error('Запись требует AudioWorklet: откройте сайт через HTTPS или localhost.');
    if(!modules.has(context))modules.set(context,context.audioWorklet.addModule(new URL('recorder-worklet.js',import.meta.url)).catch(e=>{modules.delete(context);throw e;}));
    await modules.get(context);await context.resume();
    const channels=prefs.channels,maxFrames=Math.floor((MAX_RECORDING_BYTES-56)/(channels*4));
    node=new AudioWorkletNode(context,'vital-voice-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:channels,channelCountMode:'explicit',processorOptions:{channels,maxFrames}});
    node.port.onmessage=({data})=>onMessage({...data,context,settings});
    node.onprocessorerror=()=>onMessage({type:'error',message:'Ошибка захвата аудио. Повторите запись.'});
    source=context.createMediaStreamSource(stream);source.connect(node);node.connect(context.destination);
    return {cancel,stop:()=>node.port.postMessage({type:'stop'}),context};
  }catch(e){cancel();throw e;}
}
export class VoiceRecorder{
  constructor({mediaDevices=globalThis.navigator?.mediaDevices,storage,createCapture=browserCapture,onChange=()=>{},onStarted=()=>null,onError=()=>{},contextProvider}={}){
    this.media=mediaDevices;this.storage=storage;this.captureFactory=createCapture;this.onChange=onChange;this.onStarted=onStarted;this.onError=onError;this.contextProvider=contextProvider;
    this.prefs={...defaults};try{const p=JSON.parse(storage?.getItem('vital-recording-v1')||'null');if(p&&typeof p.deviceId==='string')this.prefs={deviceId:p.deviceId,channels:p.channels===2?2:1,rate:[44100,48000,96000].includes(p.rate)?p.rate:0,processing:p.processing===true,configured:p.configured===true};}catch{}
    this.state='idle';this.devices=[];this.generation=0;this.take=null;this.pcm=null;this.status=this.prefs.configured?'Сохранены настройки устройства. Нажмите «Записать».':'Настройте устройство записи.';
  }
  get active(){return this.state!=='idle';}
  save(){try{this.storage?.setItem('vital-recording-v1',JSON.stringify(this.prefs));}catch{}}
  emit(){this.onChange(this);}
  check(){if(!this.media?.getUserMedia||globalThis.isSecureContext===false)throw new Error('Микрофон доступен через HTTPS или localhost в браузере.');}
  constraints(){return {video:false,audio:{...(this.prefs.deviceId!=='default'?{deviceId:{exact:this.prefs.deviceId}}:{}),channelCount:{ideal:this.prefs.channels},...(this.prefs.rate?{sampleRate:{ideal:this.prefs.rate}}:{}),echoCancellation:this.prefs.processing,noiseSuppression:this.prefs.processing,autoGainControl:false}};}
  async refresh(){
    this.check();this.devices=(await this.media.enumerateDevices()).filter(d=>d.kind==='audioinput');
    if(this.prefs.deviceId!=='default'&&!this.devices.some(d=>d.deviceId===this.prefs.deviceId)){this.prefs.configured=false;this.save();this.status='Выбранный микрофон недоступен. Настройте устройство заново.';}
    this.emit();return this.devices;
  }
  update(values){if(this.active)return;Object.assign(this.prefs,values,{configured:false});this.save();this.status='Подтвердите настройки устройства.';this.emit();}
  async configure(){
    if(this.active)return;this.check();const g=++this.generation;this.state='configuring';this.status='Ожидание разрешения микрофона…';this.emit();let stream;
    try{
      stream=await this.media.getUserMedia(this.constraints());if(g!==this.generation)return;
      if(!stream.getAudioTracks().some(t=>t.readyState==='live'))throw new Error('Микрофон не передаёт аудио.');
      this.settings=stream.getAudioTracks()[0].getSettings();this.label=stream.getAudioTracks()[0].label;
      this.prefs.configured=true;await this.refresh();if(g!==this.generation)return;this.save();this.status='Микрофон настроен. Можно начинать запись.';
    }catch(e){if(g!==this.generation)return;this.prefs.configured=false;this.save();this.status=recordingError(e);throw e;}
    finally{release(stream);if(g===this.generation){this.state='idle';this.emit();}}
  }
  async start(){
    if(this.active)return;if(!this.prefs.configured)throw new Error('Сначала настройте и подтвердите устройство записи.');this.check();
    const g=++this.generation;this.state='arming';this.pcm=null;this.anchor=null;this.status='Подготовка записи…';this.emit();
    try{
      const stream=await this.media.getUserMedia(this.constraints());if(g!==this.generation){release(stream);return;}
      this.stream=stream;
      for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>{if(g===this.generation){this.prefs.configured=false;this.save();this.stop();}},{once:true});
      const capture=await this.captureFactory(stream,this.prefs,data=>{if(g===this.generation)this.message(data);},this.contextProvider);
      if(g!==this.generation){capture.cancel();release(stream);return;}this.capture=capture;
    }catch(e){if(g!==this.generation)return;this.clean();this.state='idle';if(['NotAllowedError','NotFoundError','OverconstrainedError'].includes(e?.name)){this.prefs.configured=false;this.save();}this.status=recordingError(e);this.emit();throw e;}
  }
  message(data){
    try{
      if(data.type==='started'){
        this.pcm=new RecordingPCM(data.rate,this.prefs.channels);this.settings=data.settings;this.anchor=this.onStarted(data);this.state='recording';this.status='Идёт запись · мониторинг выключен';
      }else if(data.type==='chunk')this.pcm?.append(data);
      else if(data.type==='stopped'){
        if(!this.pcm||data.frames!==this.pcm.frames)throw new Error('Запись прервана: получены не все аудиоданные.');
        const pcm=this.pcm,blob=new Blob([pcm.wav()],{type:'audio/wav'});
        this.take={blob,duration:pcm.duration,rate:pcm.rate,channels:pcm.channels,anchor:this.anchor,created:new Date(),settings:this.settings};
        this.clean();this.pcm=null;this.state='idle';this.status=data.reason==='limit'?'Дубль завершён: достигнут размер WAV 32 МБ. Добавьте его и начните следующий.':'Запись готова. Добавьте в проект или скачайте WAV.';
      }else if(data.type==='error')throw new Error(data.message);
      this.emit();
    }catch(e){this.cancel();this.status=recordingError(e);this.emit();this.onError(e);}
  }
  stop(){
    if(this.state==='recording'){
      this.state='finishing';this.status='Завершение записи…';release(this.stream);this.stream=null;this.capture?.stop();
      if(this.state==='finishing')this.finishTimeout=setTimeout(()=>{if(this.state==='finishing'){this.cancel();this.status='Захват прерван до завершения WAV. Повторите запись.';this.emit();}},3000);
      this.emit();
    }else if(['arming','configuring'].includes(this.state))this.cancel();
  }
  clean(){clearTimeout(this.finishTimeout);release(this.stream);this.stream=null;this.capture?.cancel();this.capture=null;}
  cancel(){++this.generation;this.clean();this.pcm=null;this.state='idle';this.status=this.take?'Предыдущая запись сохранена.':'Запись отменена.';this.emit();}
}
