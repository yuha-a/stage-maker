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
export function normalizeVenue(raw){
  const v={name:String(raw.name??'').trim().slice(0,100),width:Number(raw.width),depth:Number(raw.depth),columns:Number(raw.columns),gap:Number(raw.gap),rowGap:Number(raw.rowGap),seatWidth:Number(raw.seatWidth),rowPitch:Number(raw.rowPitch),front:Number(raw.front)};
  if(!v.name)throw Error('会場名を入力してください');
  for(const [k,a,b] of [['width',5,300],['depth',5,300],['columns',1,30],['gap',0,20],['rowGap',0,20],['seatWidth',.2,2],['rowPitch',.3,3],['front',0,100]]) if(!Number.isFinite(v[k])||v[k]<a||v[k]>b)throw Error('会場設定に範囲外の数値があります');
  if(!Number.isInteger(v.columns)||v.front>=v.depth) throw Error('ブロック数や前方余白を確認してください');
  return v;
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
    const n=Number(raw.leftMargin);if(!Number.isFinite(n)||n<0||n>300)throw Error('左側余白は0〜300mで指定してください');grid.leftMargin=n;
  }
  return grid;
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
    const naturalCols=kind==='numbered'?items.reduce((n,b)=>Math.max(n,parts(b.name)[1]),0):(primary?grid.blockCols||venue.columns:venue.columns);
    const cols=kind==='numbered'?Math.max(naturalCols,primary?grid.blockCols||0:0):naturalCols;
    const naturalRows=kind==='numbered'?items.reduce((n,b)=>Math.max(n,alphaIndex(parts(b.name)[0])+1),0):items.reduce((n,b)=>Math.max(n,Math.floor(alphaIndex(b.name)/Math.max(1,cols))+1),0);
    const rows=Math.max(naturalRows,primary?grid.blockRows||0:0);
    if(!rows||!cols)continue;
    if(primary&&((grid.blockRows&&naturalRows>grid.blockRows)||(kind==='numbered'&&grid.blockCols&&naturalCols>grid.blockCols)))rangeExpanded=true;
    const sectionTop=top;
    sections.push({kind,rows,cols,top:sectionTop});
    const at=(row,col)=>kind==='numbered'?alphaLabel(row)+(col+1):alphaLabel(row*cols+col);
    const point=(row,col)=>({x:grid.leftMargin+col*pitchX,y:sectionTop+row*pitchY});
    for(const b of items){
      const [letters,number]=parts(b.name),ordinal=alphaIndex(letters);
      const row=kind==='numbered'?ordinal:Math.floor(ordinal/cols),col=kind==='numbered'?number-1:ordinal%cols;
      const p=point(row,col),o=overrides[b.name]||{};
      b.defaultX=p.x;b.defaultY=p.y;b.gridRow=row;b.gridCol=col;
      b.x=Number.isFinite(o.x)?o.x:p.x;b.y=Number.isFinite(o.y)?o.y:p.y;
    }
    totalSlots+=rows*cols;
    if(rows*cols+slots.length<=maxGuides){
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        const name=at(row,col),p=point(row,col),actual=actualMap.get(name);
        if(actual&&items.includes(actual)){slots.push({...actual,observed:true});}
        else {slots.push({name,gridRow:row,gridCol:col,...p,w:basicSeats*venue.seatWidth,h:basicRows*venue.rowPitch,rows:basicRows,seats:basicSeats,observedRows:0,observedSeats:0,observed:false});}
      }
    }else{ // Preserve absolute coordinates but avoid millions of unobserved SVG nodes.
      sparseGuides=true;slots.push(...items.map(b=>({...b,observed:true})));
    }
    width=Math.max(width,grid.leftMargin+(cols-1)*pitchX+slotW);
    height=Math.max(height,sectionTop+(rows-1)*pitchY+slotH);
    top=sectionTop+rows*pitchY+(mixed?venue.rowGap:0);
  }
  const primary=sections.find(s=>s.kind===mode);
  const effective={mode,blockRows:primary?.rows||grid.blockRows||0,blockCols:primary?.cols||grid.blockCols||(mode==='letters'?venue.columns:0),seatRows:basicRows,seatCols:basicSeats,leftMargin:grid.leftMargin};
  const expanded=rangeExpanded||Boolean(grid.seatRows&&maxRows>grid.seatRows)||Boolean(grid.seatCols&&maxSeats>grid.seatCols);
  const overflow=width>venue.width+.001||height>venue.depth+.001||blocks.some(b=>b.x<0||b.y<0||b.x+b.w>venue.width+.001||b.y+b.h>venue.depth+.001);
  return {blocks,slots,sections,effective,numbered:mode==='numbered',mixed,mismatch,overflow,expanded,sparseGuides,totalSlots,width,height,basicRows,basicSeats,slotW,slotH};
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
  return mergeSeats(responses).flatMap(s=>{const b=map.get(s.block);return b?[{...s,x:b.x+(s.seat-1)*venue.seatWidth,y:b.y+(s.row-1)*venue.rowPitch,w:venue.seatWidth,h:venue.rowPitch}]:[];});
}
// Empty-area candidates only. Unreported positions are not rendered or filled.
export function predictEmptyAreas(rects, venue){
  if(rects.length<5)return [];
  const cols=Math.min(80,Math.max(10,Math.ceil(venue.width/1.25))), rows=Math.min(80,Math.max(10,Math.ceil(venue.depth/1.25)));
  const cw=venue.width/cols,ch=venue.depth/rows,grid=Array.from({length:rows},()=>Array(cols).fill(false));
  for(const r of rects){for(let j=Math.max(0,Math.floor(r.y/ch));j<Math.min(rows,Math.ceil((r.y+r.h)/ch));j++)for(let i=Math.max(0,Math.floor(r.x/cw));i<Math.min(cols,Math.ceil((r.x+r.w)/cw));i++)grid[j][i]=true;}
  const candidates=[];let heights=Array(cols).fill(0);
  for(let y=0;y<rows;y++){
    heights=heights.map((h,i)=>grid[y][i]?0:h+1);
    for(let i=0;i<cols;i++){let h=Infinity;for(let j=i;j<cols;j++){h=Math.min(h,heights[j]);if(h===0)break;const w=(j-i+1)*cw,d=h*ch;if(w>=3&&d>=2&&w*d>=10){const x=i*cw,top=(y-h+1)*ch;const score=w*d*(top<venue.depth*.25?1.25:1);candidates.push({x,y:top,w,h:d,score});}}}
  }
  const best=[];for(const a of candidates.sort((a,b)=>b.score-a.score)){if(best.some(b=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y))continue;best.push({...a,id:uid(),rotation:0,label:'空白候補 '+(best.length+1),type:'candidate'});if(best.length===3)break;}
  return best;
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
