// Keep transport failures separate from codec errors; never decode a partial body.
export async function fetchSampleBytes(url,{fetcher=globalThis.fetch,isCurrent=()=>true,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  for(let attempt=0;attempt<3;attempt++){
    if(!isCurrent())throw new Error('Загрузка отменена.');
    try{
      const response=await fetcher(url,{cache:'no-store'});
      if(!response.ok){
        const error=new Error('HTTP '+response.status);error.status=response.status;
        throw error;
      }
      const bytes=await response.arrayBuffer();
      const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
      // Fetch transparently decompresses gzip/br; their wire length is different.
      if((!encoding||encoding==='identity')&&length!==null&&/^\d+$/.test(length)&&Number(length)!==bytes.byteLength)
        throw new Error(`Неполный ответ сервера: ${bytes.byteLength} из ${length} байт.`);
      if(!bytes.byteLength)throw new Error('Сервер вернул пустой сэмпл.');
      return bytes;
    }catch(error){
      const retryable=!error.status||[502,503,504].includes(error.status);
      if(attempt===2||!retryable||!isCurrent()){
        const failure=new Error('Загрузка сэмпла: '+error.message);failure.status=error.status;throw failure;
      }
      await wait(150*(attempt+1));
    }
  }
}
