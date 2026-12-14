// Shared by local browser and desktop virtual-host UI; no HTTP API required.
const response=await fetch(new URL('./app-version.json',import.meta.url),{cache:'no-store'});
if(!response.ok)throw new Error('Не удалось прочитать версию Meat Loops.');
const info=await response.json();
if(typeof info.version!=='string'||!/^\d+\.\d+(?:\.\d+)?$/.test(info.version))throw new Error('Некорректная версия Meat Loops.');
export const APP_VERSION=info.version;
