import {normalizeInstrument,INSTRUMENTS,IMPORTED_INSTRUMENTS} from './synth.js';
import {sampleSettings,sampleSettingsOverrides} from './sampler.js';
import {mixerRouting} from './mixer-routing.js';
import {legacyInstrumentAdapter} from './legacy-instrument-adapters.js';
import {normalizeWaveTraveller} from './wave-traveller-dsp.js';

// Used for both imported channels and channels created during editing.
export function normalizeChannel(channel){
  const input=channel.effects&&typeof channel.effects==='object'?channel.effects:{};
  const limits={delay:[0,.7,0],reverb:[0,.7,0],time:[.03,1.5,.25],feedback:[0,.7,.28]};
  channel.effects=Object.fromEntries(Object.entries(limits).map(([key,[min,max,fallback]])=>{
    const value=input[key];return [key,typeof value==='number'&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback];
  }));
  if(channel.kind==='synth')channel.instrument=normalizeInstrument(channel.instrument);
  if(channel.waveTraveller)channel.waveTraveller=normalizeWaveTraveller(channel.waveTraveller);
  if(channel.sampleSettings)channel.sampleSettings=channel.sampleMap?.zones?.length?sampleSettingsOverrides(channel):sampleSettings(channel);
  return channel;
}

// These are explicitly labelled Meat Loops substitutes, never decoded FL presets.
export function suggestedInstrument(channel){
  const plugin=String(channel.plugin||channel.sourcePlugin||'').toLowerCase();
  if(!['sytrus','harmor','morphine','poizone','flex','3x osc','3xosc','harmless'].includes(plugin))return null;
  const name=String(channel.name||'').toLowerCase();
  if(/sub|bass|808/.test(name))return normalizeInstrument('night-bass');
  if(plugin==='sytrus')return normalizeInstrument('metal-fm');
  if(plugin==='morphine'||plugin==='harmor')return normalizeInstrument('harmonic-pluck');
  if(plugin==='flex')return normalizeInstrument('air-pad');
  return normalizeInstrument('init');
}

export function standaloneProject(project){
  delete project.originalSource;delete project.nativeEdits;delete project.previewUnsupported;
  project.report ||= {format:'VITAL',warnings:[]};project.report.warnings ||= [];
  const substitutions=[];
  for(const c of project.channels){
    if(c.kind==='unsupported'&&String(c.plugin||'').toLowerCase()==='flex'&&c.flex?.patch){
      c.kind='synth';c.sourcePlugin=c.plugin;c.soundCompatibility='decoded-controls-independent-source';
      c.instrument=normalizeInstrument({engine:'flex',flexPatch:c.flex.patch});
    }
    // Upgrade an older saved import only when it still has a decoded parameter
    // model and has not been explicitly changed to another instrument.
    if(c.kind==='unsupported'&&String(c.plugin||'').toLowerCase()==='sytrus'&&c.sytrus?.patch){
      c.kind='synth';c.sourcePlugin=c.plugin;c.soundCompatibility='decoded-partial';
      c.instrument=normalizeInstrument({engine:'sytrus',sytrusPatch:c.sytrus.patch});
    }
    if(c.kind==='unsupported'&&!c.midiOut&&![3,5].includes(c.sourceType)){
      const adapter=legacyInstrumentAdapter(c),instrument=adapter?.instrument||suggestedInstrument(c);
      if(adapter){c.instrumentCompatibility=adapter.fidelity;c.importedInstrumentMetadata=adapter.metadata;}
      if(instrument){c.kind='synth';c.instrument=instrument;c.sourcePlugin=c.plugin;c.soundCompatibility='substitute';substitutions.push(c);}
    }
    normalizeChannel(c);
  }
  if(project.mixer?.inserts)for(const warning of mixerRouting(project.mixer.inserts).warnings)if(!project.report.warnings.includes(warning))project.report.warnings.push(warning);
  if(substitutions.length){
    const message='Инструменты FL заменены собственными инструментами Meat Loops. Это приближённые тембры; исходные FL-пресеты и эффекты не исполняются.';
    if(!project.report.warnings.includes(message))project.report.warnings.unshift(message);
  }
  return project;
}

export function instrumentLabel(c){
  if(c.midiOut)return `MIDI Out · порт ${c.midiOut.port}`;
  if(c.kind==='sample'&&c.waveTraveller)return 'ML Scratch · Wave Traveller';
  if(c.kind==='sample')return 'ML Sampler';
  if(c.kind==='unsupported')return 'Инструмент не назначен';
  if(c.instrument?.engine==='mobile')return 'ML Mobile · '+(c.sourcePlugin||'FLM');
  return [...INSTRUMENTS,...IMPORTED_INSTRUMENTS].find(e=>e.id===normalizeInstrument(c.instrument).engine)?.name||'ML Analog';
}
