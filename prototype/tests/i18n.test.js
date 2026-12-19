import {test} from 'node:test';
import assert from 'node:assert/strict';
import {languages,browserLanguage,t,setCatalog} from '../web/i18n.js';
import en from '../web/lang-en.js';
import {catalogEffects} from '../web/effect-catalog.js';

test('browser locale fallback for static hosts',()=>{
 assert.equal(browserLanguage(['pl','zh-Hant']),'zh-TW');
 assert.equal(browserLanguage(['zh-Hans-HK']),'zh');
 assert.equal(browserLanguage(['pt-BR']),'pt');
 assert.equal(browserLanguage(['uk']),'en');
});

test('each catalog has complete, nonempty labels and the same placeholders',async()=>{
 assert.equal(Object.keys(languages).length,14);
 for(const code of Object.keys(languages)){
  const strings=(await import('../web/lang-'+code.toLowerCase()+'.js')).default;
  assert.deepEqual(Object.keys(strings).sort(),Object.keys(en).sort());
  for(const [key,value] of Object.entries(strings)){
   assert.ok(value.trim(),code+' '+key);
   assert.equal(value.split('{}').length,key.split('{}').length,code+' '+key);
   if(code!=='ru')assert.doesNotMatch(value,/[А-Яа-яЁё]/,code+' '+key);
  }
  setCatalog(strings);
  assert.equal(t('  Открыть '),'  '+strings['Открыть']+' ');
  assert.ok(t('7 каналов').includes('7'));
  assert.ok(t('12 нот · активный канал · 8 beats').includes('8'));
  assert.ok(t('Color 13').includes('13'));
  assert.equal(t('Инструмент · Сохранить'),strings['Инструмент']+' · Сохранить');
  assert.equal(t('Новая песня.wav'),'Новая песня.wav');
 }
});
test('search translated FX category and preserve internal values',()=>{
 setCatalog(en);
 assert.ok(catalogEffects('Distortion','Искажение',t).length>0);
 assert.equal(t('Color 5'),'Color 5');
 assert.equal(t('3 каналов'),'3 Channels');
 assert.equal(t('Закрыть: Открыть проект'),'Close: Open project');
});
