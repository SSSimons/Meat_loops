// Keep the imported hue, but ensure active notes remain readable on a dark grid.
export function activeNoteColor(color){
  const hex=/^#[0-9a-f]{6}$/i.test(color)?color:'#b6d982';
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const light=(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)/255;
  const mix=light<.72?(.72-light)/(1-light):0;
  return '#'+rgb.map(v=>Math.round(v+(255-v)*mix).toString(16).padStart(2,'0')).join('');
}
