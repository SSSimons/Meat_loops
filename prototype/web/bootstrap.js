// URL fragments never reach HTTP logs or Referer headers. Remove it before any
// asynchronous work, then trade the capability for a private HttpOnly cookie.
async function consumeLink(){
    const token=new URLSearchParams(location.hash.slice(1)).get('access');if(!token)return false;
    history.replaceState(null,'',location.pathname+location.search);
    const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
    if(!response.ok)throw new Error('Ссылка недействительна или была заменена владельцем.');
    location.replace('/');return true;
}
function showError(error){const status=document.getElementById('entryStatus')||document.getElementById('status');if(status)status.textContent=error.message;}
async function checkServerVersion(){
    const [healthResponse,filesResponse]=await Promise.all([
        fetch('/api/health',{cache:'no-store'}),fetch('/app-version.json',{cache:'no-store'})
    ]);
    if(!healthResponse.ok||!filesResponse.ok)return;
    const [health,files]=await Promise.all([healthResponse.json(),filesResponse.json()]);
    if((health.standalone===true||health.name==='Meat Loops')&&typeof health.version==='string'&&typeof files.version==='string'&&health.version!==files.version)
        throw new Error(`Сервер Meat Loops ${health.version}, файлы интерфейса ${files.version}. Перезапустите Meat Loops и обновите страницу.`);
    return health;
}
function hidePathInput(field,button){
    const input=document.getElementById(field);
    const separator=input?.previousElementSibling;
    if(separator?.classList.contains('separator'))separator.hidden=true;
    for(const control of [input,document.getElementById(button)]){
        if(control){control.disabled=true;control.hidden=true;}
    }
}
// Opening an entry link while already on / is a same-document navigation.
window.addEventListener('hashchange',()=>consumeLink().catch(showError));
async function localizePage(){
  const classes=document.documentElement?.classList;
  if(!classes?.contains('loading-language'))return;
  try { await (await import('./i18n.js')).initLanguages(); }
  catch(error){ console.error('Meat Loops language files',error); }
  finally { classes.remove('loading-language'); }
}
try {
  const redirecting=await consumeLink();
  if(!redirecting)await localizePage();
  if(!redirecting&&!document.body.hasAttribute('data-vital-entry')){
    const response=await fetch('/api/session');
    if(response.status!==404){if(!response.ok){location.replace('/');throw new Error('Требуется уникальная ссылка.');}
      document.documentElement.dataset.mode='web';
      const badge=document.querySelector('.local-indicator');if(badge)badge.textContent='● Онлайн';
    }
    const health=await checkServerVersion();
    if(response.status!==404||health?.projectPath!==true){
      const open=document.getElementById('pathBtn');if(open)open.textContent='Открыть проект…';
      hidePathInput('projectPath','openPath');
    }
    if(response.status!==404||health?.packPath!==true)hidePathInput('packPath','openPackPath');
    await import('./app.js');
  }
}catch(error){await localizePage();showError(error);}
