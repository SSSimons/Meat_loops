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
 const keys=Object.keys(en).sort();
 const slots=keys.map(key=>key.split('{}').length);
 for(const code of Object.keys(languages)){
  const strings=(await import('../web/lang-'+code.toLowerCase()+'.js')).default;
  assert.deepEqual(Object.keys(strings).sort(),keys,code);
  for(const [i,key] of keys.entries()){
   const value=strings[key];
   assert.ok(value.trim(),code+' '+key);
   assert.equal(value.split('{}').length,slots[i],code+' '+key);
   if(code!=='ru')assert.doesNotMatch(value,/[А-Яа-яЁё]/,code+' '+key);
  }
  setCatalog(strings);
  assert.equal(t('  Открыть '),'  '+strings['Открыть']+' ');
  assert.equal(t('7 каналов'),strings['{} каналов'].replace('{}','7'),code);
  assert.equal(t('12 нот · активный канал · 8 beats'),
    strings['{} нот · активный канал · {} beats'].replace('{}','12').replace('{}','8'),code);
  assert.equal(t('Color 13'),strings['Color {}'].replace('{}','13'),code);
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
