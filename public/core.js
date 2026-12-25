export const CHANNELS = ['','FC1次','FC2次','カラモバ1次','カラモバ2次'];
export const COLORS = {'':'#8593aa','FC1次':'#4e75d5','FC2次':'#72b4dc','カラモバ1次':'#e584a6','カラモバ2次':'#aa8ad5'};
export const uid = () => globalThis.crypto.randomUUID().replaceAll('-','');
export const num = (v, min, max) => {const n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):min;};
export const blockName = v => String(v??'').normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'');
export function normalizeResponse(raw, dates) {
  const r={date:String(raw.date??'').trim(),block:blockName(raw.block),row:Number(raw.row),seat:Number(raw.seat),channel:String(raw.channel??'').trim()};
  if(!(dates??[]).includes(r.date)) throw Error('登録済みの公演日を選んでください');
  if(!/^[A-Z]{1,3}(?:[1-9][0-9]{0,2})?$/.test(r.block)) throw Error('ブロックは A または A1 の形式で入力してください');
  if(!Number.isInteger(r.row)||r.row<1||r.row>200||!Number.isInteger(r.seat)||r.seat<1||r.seat>300) throw Error('列は1〜200、番号は1〜300の整数で入力してください');
  if(!CHANNELS.includes(r.channel)) throw Error('当選枠が不正です');
  return r;
}
// A venue is identified by its name only. Rendering pitches are internal,
 // not measured properties of the real concert hall.
export function normalizeVenue(raw){
  const name=String(raw?.name??'').trim().slice(0,100);
  if(!name)throw Error('会場名を入力してください');
  return {name};
}
export function drawingMetrics(raw={}){
  const value=(k,fallback,min,max,integer=false)=>{
    const n=raw[k];return typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max&&(!integer||Number.isInteger(n))?n:fallback;
  };
  // Retain legacy manual spacing so saved block and stage positions keep their meaning.
  // Width/depth from legacy venue data are deliberately not used.
  return {name:raw.name||'',id:raw.id,columns:value('columns',10,1,999,true),gap:value('gap',1,0,20),rowGap:value('rowGap',1,0,20),seatWidth:value('seatWidth',.5,.2,2),rowPitch:value('rowPitch',.8,.3,3),front:value('front',5,0,100)};
}
const parts=s=>{const m=s.match(/^([A-Z]+)(\d+)?$/);return [m?.[1]??s,Number(m?.[2]??0)]};
export const compareBlocks=(a,b)=>{const [x,i]=parts(a),[y,j]=parts(b);return x.length-y.length||x.localeCompare(y)||i-j;};
// Spreadsheet-style ordinal: A=0, Z=25, AA=26.
export function alphaIndex(label){let n=0;for(const c of String(label))n=n*26+c.charCodeAt(0)-64;return n-1;}
export function alphaLabel(index){let n=index+1,out='';while(n>0){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26);}return out;}
export function normalizeGrid(raw={}){
  const mode=['auto','numbered','letters'].includes(raw.mode)?raw.mode:'auto';
  const bounds={blockRows:18278,blockCols:999,seatRows:200,seatCols:300};
  const grid={mode,leftMargin:0};
  for(const [k,max] of Object.entries(bounds)){
    const v=raw[k];
    if(v===undefined||v===null||v==='')continue;
    const n=Number(v);if(!Number.isInteger(n)||n<1||n>max)throw Error('ブロック・座席の基本サイズを確認してください');
    grid[k]=n;
  }
  if(raw.leftMargin!==undefined&&raw.leftMargin!==null&&raw.leftMargin!==''){
    const n=Number(raw.leftMargin);if(!Number.isFinite(n)||n<0||n>300)throw Error('左側余白は0〜300の表示単位で指定してください');grid.leftMargin=n;
  }
  return grid;
}
export const normalizeRotation=value=>[0,90,180,270].includes(value)?value:0;
export function blockFootprint(w,h,rotation=0){
  return rotation===90||rotation===270?{displayW:h,displayH:w}:{displayW:w,displayH:h};
}
// Coordinates are the upper-left of the rotated footprint, not its pivot.
export function blockTransform(b){
  switch(normalizeRotation(b.rotation)){
    case 90:return `translate(${b.x+b.h} ${b.y}) rotate(90)`;
    case 180:return `translate(${b.x+b.w} ${b.y+b.h}) rotate(180)`;
    case 270:return `translate(${b.x} ${b.y+b.w}) rotate(270)`;
    default:return `translate(${b.x} ${b.y})`;
  }
}
export function rotatedRect(b,x,y,w,h){
  switch(normalizeRotation(b.rotation)){
    case 90:return {x:b.x+b.h-y-h,y:b.y+x,w:h,h:w};
    case 180:return {x:b.x+b.w-x-w,y:b.y+b.h-y-h,w,h};
    case 270:return {x:b.x+y,y:b.y+b.w-x-w,w:h,h:w};
    default:return {x:b.x+x,y:b.y+y,w,h};
  }
}
const roundPosition=n=>Math.max(0,Math.round(n*10000)/10000);
function patchPlacement(overrides,blocks,position){
  const result={...overrides};
  for(const b of blocks){
    const p=position(b);
    result[b.name]={...result[b.name],x:roundPosition(p.x),y:roundPosition(p.y),rotation:normalizeRotation(p.rotation??b.rotation)};
  }
  return result;
}
export function moveBlocks(overrides,blocks,dx,dy){
  if(!blocks.length||!Number.isFinite(dx)||!Number.isFinite(dy))return overrides;
  const delta=clampMove(blocks,dx,dy);
  return patchPlacement(overrides,blocks,b=>({x:b.x+delta.dx,y:b.y+delta.dy}));
}
export function clampMove(blocks,dx,dy){
  return {dx:Math.max(dx,-Math.min(...blocks.map(b=>b.x))),dy:Math.max(dy,-Math.min(...blocks.map(b=>b.y)))};
}
export function rotateBlocks(overrides,blocks,angle){
  if(!blocks.length||![90,180,270].includes(angle))return overrides;
  return patchPlacement(overrides,blocks,b=>{
    const rotation=(normalizeRotation(b.rotation)+angle)%360;
    const {displayW,displayH}=blockFootprint(b.w,b.h,rotation);
    return {x:b.x+(b.displayW-displayW)/2,y:b.y+(b.displayH-displayH)/2,rotation};
  });
}
// Equal-spacing operations pack in the current spatial order, with aligned tops/lefts.
export function alignBlocks(overrides,blocks,kind,gap=1){
  if(blocks.length<2||!['horizontal','vertical','left','top'].includes(kind))return overrides;
  const x=Math.min(...blocks.map(b=>b.x)),y=Math.min(...blocks.map(b=>b.y));
  if(kind==='left'||kind==='top')return patchPlacement(overrides,blocks,b=>({x:kind==='left'?x:b.x,y:kind==='top'?y:b.y}));
  const horizontal=kind==='horizontal';
  const ordered=[...blocks].sort((a,b)=>(horizontal?a.x-b.x:a.y-b.y)||compareBlocks(a.name,b.name));
  gap=Number.isFinite(gap)?Math.max(0,gap):1;
  let offset=horizontal?x:y;
  return patchPlacement(overrides,ordered,b=>{
    const p={x:horizontal?offset:x,y:horizontal?y:offset};
    offset+=(horizontal?b.displayW:b.displayH)+gap;return p;
  });
}
export function resetPlacement(overrides){
  return Object.fromEntries(Object.entries(overrides).map(([name,o])=>{
    const {x,y,rotation,...rest}=o;return [name,rest];
  }).filter(([,o])=>Object.keys(o).length));
}
export function layoutBlocks(responses, venue, overrides={}, config={}) {
  const grid=normalizeGrid(config||{});
  const by=new Map();
  for(const r of responses){
    if(!/^[A-Z]{1,3}(?:[1-9][0-9]{0,2})?$/.test(r.block))continue;
    const old=by.get(r.block)||{name:r.block,observedRows:0,observedSeats:0};
    old.observedRows=Math.max(old.observedRows,r.row);old.observedSeats=Math.max(old.observedSeats,r.seat);by.set(r.block,old);
  }
  const blocks=[...by.values()].sort((a,b)=>compareBlocks(a.name,b.name));
  // Common dimensions are derived from every response, not from the selected date.
  const maxRows=blocks.reduce((n,b)=>Math.max(n,b.observedRows),0),maxSeats=blocks.reduce((n,b)=>Math.max(n,b.observedSeats),0);
  const basicRows=Math.max(1,grid.seatRows||0,maxRows),basicSeats=Math.max(1,grid.seatCols||0,maxSeats);
  let slotRows=basicRows,slotSeats=basicSeats;
  for(const b of blocks){
    const o=overrides[b.name]||{};
    // A per-block override may shrink a block's guide, but never hides observed seats.
    b.rows=Math.max(b.observedRows,Number.isInteger(o.rows)&&o.rows>0?o.rows:basicRows);
    b.seats=Math.max(b.observedSeats,Number.isInteger(o.seats)&&o.seats>0?o.seats:basicSeats);
    b.w=b.seats*venue.seatWidth;b.h=b.rows*venue.rowPitch;
    b.rotation=normalizeRotation(o.rotation);Object.assign(b,blockFootprint(b.w,b.h,b.rotation));
    slotRows=Math.max(slotRows,b.rows);slotSeats=Math.max(slotSeats,b.seats);
  }
  const slotW=slotSeats*venue.seatWidth,slotH=slotRows*venue.rowPitch;
  const pitchX=slotW+venue.gap,pitchY=slotH+venue.rowGap;
  const numberedBlocks=blocks.filter(b=>parts(b.name)[1]>0),letterBlocks=blocks.filter(b=>parts(b.name)[1]===0);
  const hasNumbered=numberedBlocks.length>0,hasLetters=letterBlocks.length>0;
  const mode=grid.mode==='auto'?(hasLetters&&!hasNumbered?'letters':'numbered'):grid.mode;
  const mixed=hasNumbered&&hasLetters;
  const mismatch=(mode==='numbered'&&hasLetters)||(mode==='letters'&&hasNumbered);
  const slots=[],sections=[];
  const maxGuides=1200;
  let top=venue.front, width=grid.leftMargin,height=top,sparseGuides=false,totalSlots=0,rangeExpanded=false;
  const actualMap=new Map(blocks.map(b=>[b.name,b]));
  const groups=mode==='letters'?[['letters',letterBlocks],['numbered',numberedBlocks]]:[['numbered',numberedBlocks],['letters',letterBlocks]];
  for(const [kind,items] of groups){
    const primary=kind===mode;
    if(!primary&&!items.length)continue;
    // Compact alphabetic names using only names observed across all concert dates.
    // Numeric gaps within an observed prefix still represent their original positions.
    const letters=[...new Set(items.map(b=>parts(b.name)[0]))];
    const letterIndex=new Map(letters.map((name,i)=>[name,i]));
    const fixedCols=primary?grid.blockCols||0:0;
    const naturalCols=kind==='numbered'?items.reduce((n,b)=>Math.max(n,parts(b.name)[1]),0):Math.min(items.length,venue.columns);
    const cols=kind==='numbered'?Math.max(naturalCols,fixedCols):(fixedCols||naturalCols);
    const naturalRows=kind==='numbered'?letters.length:Math.ceil(items.length/Math.max(1,cols));
    // Explicit manual grid dimensions can reserve trailing drawing space, but no
    // invented alphabet names are filled into that space.
    const rows=Math.max(naturalRows,primary?grid.blockRows||0:0);
    if(!rows||!cols)continue;
    if(primary&&((grid.blockRows&&naturalRows>grid.blockRows)||(kind==='numbered'&&grid.blockCols&&naturalCols>grid.blockCols)))rangeExpanded=true;
    const sectionTop=top;
    sections.push({kind,rows,cols,top:sectionTop});
    const point=(row,col)=>({x:grid.leftMargin+col*pitchX,y:sectionTop+row*pitchY});
    for(const b of items){
      const [label,number]=parts(b.name),ordinal=letterIndex.get(label);
      const row=kind==='numbered'?ordinal:Math.floor(ordinal/cols),col=kind==='numbered'?number-1:ordinal%cols;
      const p=point(row,col),o=overrides[b.name]||{};
      b.defaultX=p.x;b.defaultY=p.y;b.gridRow=row;b.gridCol=col;
      b.x=Number.isFinite(o.x)?o.x:p.x;b.y=Number.isFinite(o.y)?o.y:p.y;
    }
    const guideCount=kind==='numbered'?letters.length*cols:items.length;
    totalSlots+=guideCount;
    if(guideCount+slots.length<=maxGuides){
      if(kind==='letters')slots.push(...items.map(b=>({...b,observed:true})));
      else for(let row=0;row<letters.length;row++)for(let col=0;col<cols;col++){
        const name=letters[row]+(col+1),p=point(row,col),actual=actualMap.get(name);
        if(actual){slots.push({...actual,observed:true});}
        else {slots.push({name,gridRow:row,gridCol:col,...p,w:basicSeats*venue.seatWidth,h:basicRows*venue.rowPitch,rows:basicRows,seats:basicSeats,observedRows:0,observedSeats:0,observed:false,rotation:0,displayW:basicSeats*venue.seatWidth,displayH:basicRows*venue.rowPitch});}
      }
    }else{
      sparseGuides=true;slots.push(...items.map(b=>({...b,observed:true})));
    }
    width=Math.max(width,grid.leftMargin+(cols-1)*pitchX+slotW);
    height=Math.max(height,sectionTop+(rows-1)*pitchY+slotH);
    top=sectionTop+rows*pitchY+(mixed?venue.rowGap:0);
  }
  const primary=sections.find(s=>s.kind===mode);
  const effective={mode,blockRows:primary?.rows||grid.blockRows||0,blockCols:primary?.cols||grid.blockCols||(mode==='letters'?venue.columns:0),seatRows:basicRows,seatCols:basicSeats,leftMargin:grid.leftMargin};
  const expanded=rangeExpanded||Boolean(grid.seatRows&&maxRows>grid.seatRows)||Boolean(grid.seatCols&&maxSeats>grid.seatCols);
  const overflow=width>venue.width+.001||height>venue.depth+.001||blocks.some(b=>b.x<0||b.y<0||b.x+b.displayW>venue.width+.001||b.y+b.displayH>venue.depth+.001);
  return {blocks,slots,sections,effective,numbered:mode==='numbered',mixed,mismatch,overflow,expanded,sparseGuides,totalSlots,width,height,basicRows,basicSeats,slotW,slotH};
}
// Logical drawing envelope: only response positions, block settings and
// overrides determine its extent. Old stage shapes are intentionally ignored.
export function autoLayout(responses, rawVenue, overrides={}, config={}){
  const metrics=drawingMetrics(rawVenue);
  const layout=layoutBlocks(responses,metrics,overrides,config);
  const contentWidth=layout.blocks.reduce((n,b)=>Math.max(n,b.x+b.displayW),layout.width||0);
  const contentDepth=layout.blocks.reduce((n,b)=>Math.max(n,b.y+b.displayH),layout.height||0);
  const hasGrid=layout.sections.length>0;
  const venue={...metrics,width:Math.max(hasGrid?12:20,contentWidth)+1,depth:Math.max(hasGrid?12:16,contentDepth)+1};
  return {venue,layout};
}
// No selection side effects: searching only filters the dropdown options.
const searchText=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('ja');
export function filterConcerts(events,venues,query=''){
  const terms=searchText(query).trim().split(/\s+/).filter(Boolean);
  const names=new Map(venues.map(v=>[v.id,v.name]));
  return events.filter(e=>{
    const dates=e.dates||[];
    const hay=searchText([e.title,e.artist,names.get(e.venueId),...dates,...dates.map(d=>d.replaceAll('-','/'))].join(' '));
    return terms.every(term=>hay.includes(term));
  });
}
export const seatKey=r=>r.block+'|'+r.row+'|'+r.seat;
export const responseKey=r=>r.date+'|'+seatKey(r);
export function mergeSeats(responses){
  const m=new Map();
  for(const r of responses){const k=seatKey(r);if(!m.has(k))m.set(k,{...r,count:0,channels:new Set(),dates:new Set()});const s=m.get(k);s.count++;s.channels.add(r.channel);s.dates.add(r.date);}
  return [...m.values()].map(s=>({...s,color:s.channels.size>1?'#45566e':COLORS[s.channel]}));
}
export function seatRects(responses, layout, venue){
  const map=new Map(layout.blocks.map(b=>[b.name,b]));
  return mergeSeats(responses).flatMap(s=>{const b=map.get(s.block);return b?[{...s,...rotatedRect(b,(s.seat-1)*venue.seatWidth,(s.row-1)*venue.rowPitch,venue.seatWidth,venue.rowPitch)}]:[];});
}
export function parseCSV(text){
  text=text.replace(/^\uFEFF/,'');const rows=[];let line=[],field='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;}else if(c==='"'&&field==='')quoted=true;else if(c===','){line.push(field);field='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;line.push(field);if(line.some(x=>x.trim()))rows.push(line);line=[];field='';}else field+=c;}
  if(quoted)throw Error('CSVの引用符が閉じていません');line.push(field);if(line.some(x=>x.trim()))rows.push(line);if(!rows.length)throw Error('CSVが空です');
  const aliases={'参加日':'date','公演日':'date','ブロック':'block','列':'row','番':'seat','番号':'seat','当選枠':'channel'};
  const header=rows.shift().map(h=>aliases[h.trim()]||h.trim().toLowerCase());if(!['date','block','row','seat'].every(h=>header.includes(h)))throw Error('CSVには date,block,row,seat の列が必要です');
  return rows.map((r,i)=>({line:i+2,data:Object.fromEntries(header.map((h,j)=>[h,r[j]??'']))}));
}
export function toCSV(rows){const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';return '\uFEFFdate,block,row,seat,channel\r\n'+rows.map(r=>[r.date,r.block,r.row,r.seat,r.channel].map(esc).join(',')).join('\r\n');}
