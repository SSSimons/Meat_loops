// Browser audio-host adapter. One prepared graph per selected instrument;
// note capture/timing itself lives in performance-take.js and can use native ASIO.
export class LiveInput {
  constructor(engine,{onError=()=>{}}={}){this.engine=engine;this.onError=onError;this.voices=new Map();this.controls=new Set();this.generation=0;this.state=null;this.clicks=new Set();}
  get time(){return this.state?.context.currentTime??0;}
  resume(){const ctx=this.state?.context;return ctx&&typeof ctx.startRendering!=='function'&&ctx.state!=='running'&&ctx.resume?ctx.resume():Promise.resolve();}
  async prepare(project,channel){
    this.close();const generation=this.generation,engine=this.engine;
    if(channel.kind==='unsupported')throw Error('Выберите инструмент Meat Loops или сэмпл.');
    const context=await engine.ready();if(generation!==this.generation)return false;
    const failures=await engine.loadSamples({channels:[channel]},context,()=>generation===this.generation);
    if(generation!==this.generation)return false;if(failures.length)throw Error(failures.join('; '));
    engine.setLimiter(project.masterLimiter);
    const output=context.createGain();output.connect(engine.master);
    try{
      const source={...channel,muted:false,solo:false},buses=engine.buildBuses(context,{...project,channels:[source]},output);
      this.state={context,project,channel:source,output,buses};return true;
    }catch(error){output.disconnect();throw error;}
  }
  on(id,key,velocity=100){
    const s=this.state;if(!s)return false;this.resume().catch(error=>{if(this.state!==s)return;this.silence();this.onError(error);});this.off(id);
    if(this.voices.size>=16){const oldest=this.voices.keys().next().value;this.off(oldest,true);}
    if(this.controls.size>=32){const oldest=this.controls.values().next().value;oldest.stop();this.controls.delete(oldest);}
    const control=this.engine.voice(s.context,s.channel,{type:'note',live:true,key,velocity,pan:0,finePitch:120,tick:0},this.time+.004,300,s.buses.get(s.channel.id),s.project);
    if(!control)return false;this.voices.set(id,control);this.controls.add(control);
    let remaining=control.sources.length;for(const source of control.sources)source.addEventListener?.('ended',()=>{if(--remaining===0){this.controls.delete(control);if(this.voices.get(id)===control)this.voices.delete(id);}},{once:true});
    return true;
  }
  off(id,force=false){
    const voice=this.voices.get(id);if(!voice)return;this.voices.delete(id);
    if(force)voice.stop();else voice.release?.(this.time);
  }
  click(when,accent=false){
    const s=this.state;if(!s)return;
    const oscillator=s.context.createOscillator(),gain=s.context.createGain();oscillator.frequency.value=accent?1200:800;
    gain.gain.setValueAtTime(0,when);gain.gain.linearRampToValueAtTime(.07,when+.001);gain.gain.exponentialRampToValueAtTime(.0001,when+.045);
    oscillator.connect(gain).connect(s.output);this.clicks.add(oscillator);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();this.clicks.delete(oscillator);};oscillator.start(when);oscillator.stop(when+.05);
  }
  cancelClicks(){for(const click of this.clicks){try{click.stop();}catch{}}this.clicks.clear();}
  silence(){for(const control of this.controls){try{control.stop();}catch{}}this.controls.clear();this.voices.clear();this.cancelClicks();}
  close(){
    this.generation++;this.silence();const s=this.state;this.state=null;if(!s)return;
    this.engine.disconnectBuses(s.buses);s.output.disconnect();
  }
}
