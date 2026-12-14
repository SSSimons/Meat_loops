// Editing controls for the independent FM6 patch imported from project data.
// No plugin UI/resources or executable state is loaded here.
export function renderSytrusEditor(root,channel,{snapshot,liveChanged,changed}){
  const patch=channel.instrument.sytrusPatch;
  if(!patch)return;
  const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
  root.append(node('h3','FM6 · операторы'));
  const grid=node('div',null,'sytrus-operators');root.append(grid);
  function control(parent,object,key,label,min,max,step){
    const short={ratio:'Ratio · частота',offsetHz:'Смещение Hz',level:'Уровень',cutoffNormalized:'Частота 0–1',cutoff:'Частота Hz',resonance:'Резонанс'};
    const group=node('label',null,'instrument-control'),caption=node('span',short[key]||label),input=node('input');
    input.type='number';input.min=min;input.max=max;input.step=step;input.value=object[key]??0;input.setAttribute('aria-label',label);
    let editing=false;
    const record=()=>{if(!editing){snapshot();editing=true;}};
    input.onpointerdown=record;input.onkeydown=record;
    input.oninput=()=>{const value=Number(input.value);if(!Number.isFinite(value)||input.value==='')return;record();object[key]=Math.max(min,Math.min(max,value));liveChanged();};
    input.onchange=()=>{editing=false;changed();};group.append(caption,input);parent.append(group);
  }
  for(let i=0;i<6;i++){
    const op=patch.operators[i],section=node('section',null,'sytrus-operator');
    section.append(node('strong','OP '+(i+1)));
    control(section,op,'ratio',`OP ${i+1} · множитель частоты`,0,64,.01);
    control(section,op,'offsetHz',`OP ${i+1} · смещение Hz`,-20000,20000,.1);
    control(section,op,'level',`OP ${i+1} · уровень`,-4,4,.01);
    control(section,patch.outputs,i,`OP ${i+1} · в выход`,-2,2,.01);
    grid.append(section);
  }
  const details=node('details',null,'sytrus-matrix');details.append(node('summary','Матрица FM · источник → оператор'));
  const table=node('table'),head=node('tr');head.append(node('th','Из / В'));
  for(let i=0;i<6;i++)head.append(node('th','OP '+(i+1)));table.append(head);
  for(let from=0;from<6;from++){
    const row=node('tr');row.append(node('th','OP '+(from+1)));
    for(let to=0;to<6;to++){
      const cell=node('td');control(cell,patch.fm[from],to,`FM OP ${from+1} → OP ${to+1}`,-64,64,.01);row.append(cell);
    }table.append(row);
  }
  details.append(table);root.append(details);
  const filters=node('details',null,'sytrus-matrix');filters.append(node('summary','Фильтры · последовательная обработка'));
  const filterGrid=node('div',null,'sytrus-operators');filters.append(filterGrid);
  patch.filters.forEach((filter,i)=>{
    const section=node('section',null,'sytrus-operator');section.append(node('strong',`F${i+1} · ${filter.mango?'Mango LP':filter.type}`));
    if(filter.cutoffMode==='normalized'||filter.cutoffMode==='vanillaHighpass')control(section,filter,'cutoffNormalized',`F${i+1} · частота (0–1)`,0,1,.001);
    else control(section,filter,'cutoff',`F${i+1} · частота Hz`,20,20000,1);
    if(filter.mango){
      control(section,filter.mango,'resonance',`F${i+1} · резонанс`,0,1,.01);
      control(section,filter.mango,'drive',`F${i+1} · Drive`,0,1,.01);
    }else control(section,filter,'resonance',`F${i+1} · резонанс`,.1,filter.cutoffMode==='vanillaHighpass'?50:24,.01);
    control(section,filter,'level',`F${i+1} · уровень`,-4,4,.01);
    filterGrid.append(section);
  });root.append(filters);
  root.append(node('p','Частоты, уровни и FM меняются в звучащих голосах. Импорт Sytrus частичный: фильтры и огибающие приближённые; часть модификаторов формы, модуляций и внутренних эффектов пока не исполняется.','instrument-notice'));
}
