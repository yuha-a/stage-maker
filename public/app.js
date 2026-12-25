import {CHANNELS,COLORS,uid,normalizeResponse,normalizeVenue,blockName,layoutBlocks,seatRects,mergeSeats,responseKey,parseCSV,toCSV,predictEmptyAreas,compareBlocks,num} from './core.js';
import {createStore} from './store.js';
const $=s=>document.querySelector(s), app=$('#app'),modal=$('#modal'),body=$('#modal-body');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opt=(value,text,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(text)}</option>`;
const fmt=n=>Number(n).toLocaleString('ja-JP');
const fmtDate=d=>d.replaceAll('-','/');
const types={main:'メインステージ',center:'センターステージ',runway:'花道',sub:'サブステージ',candidate:'空白候補'};
const field=(label,name,value,type='text',extra='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const selectField=(label,name,opts)=>`<label class="field"><span>${label}</span><select name="${name}">${opts}</select></label>`;
const button=(label,act,cls='',extra='')=>`<button type="button" class="${cls}" data-action="${act}" ${extra}>${label}</button>`;
const brand=()=>'<div class="brand"><div class="diamond" aria-hidden="true">◇</div><div><strong>diamond-stage</strong><small>Alamerl</small></div></div>';
const state={store:null,user:null,events:[],venues:[],eventId:'',responses:[],tab:'map',date:'',channel:'*',color:true,page:1,search:'',selectedShape:'',candidate:[],busy:false};
let toastId=0;
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastId);toastId=setTimeout(()=>t.classList.remove('show'),4500);}
function fail(e){console.error(e);toast(e?.message||'処理に失敗しました');}
function current(){return state.events.find(e=>e.id===state.eventId);}
function venue(){return state.venues.find(v=>v.id===current()?.venueId);}
function filtered(){return state.responses.filter(r=>(!state.date||r.date===state.date)&&(state.channel==='*'||r.channel===state.channel));}
function download(name,blob){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function openModal(title,content,handler,submit='保存'){body.innerHTML=`<h2>${esc(title)}</h2><form id="modal-form" class="stack">${content}<div class="dialog-actions">${button('キャンセル','close')}<button type="submit" class="primary">${submit}</button></div></form>`;if(!modal.open)modal.showModal();$('#modal-form').onsubmit=async(e)=>{e.preventDefault();const form=e.currentTarget;const submitBtn=form.querySelector('[type=submit]');submitBtn.disabled=true;try{if(await handler(new FormData(form),form)!==false)modal.close();}catch(err){fail(err);}finally{submitBtn.disabled=false;}};}
async function refresh(preferred=state.eventId){const [vs,es]=await Promise.all([state.store.listVenues(),state.store.listEvents()]);state.venues=vs.sort((a,b)=>a.name.localeCompare(b.name,'ja'));state.events=es.sort((a,b)=>(b.dates?.[0]||'').localeCompare(a.dates?.[0]||''));state.eventId=state.events.some(e=>e.id===preferred)?preferred:state.events[0]?.id||'';await loadResponses();}
let responseLoad=0;
async function loadResponses(){const ticket=++responseLoad,id=state.eventId;const rows=id?await state.store.listResponses(id):[];if(ticket!==responseLoad||id!==state.eventId)return;state.responses=rows;state.candidate=[];if(!current()?.dates.includes(state.date))state.date='';render();}
async function saveEvent(e){await state.store.putEvent(e);state.events=state.events.map(x=>x.id===e.id?e:x);state.candidate=[];render();}
async function changeEvent(id){state.eventId=id;state.tab='map';state.date='';state.channel='*';state.search='';state.page=1;state.selectedShape='';await loadResponses();}
function layout(){return layoutBlocks(state.responses,venue(),current().overrides||{});}
function svgMap(){
  const v=venue(),l=layout(),rects=seatRects(filtered(),l,v),event=current();
  const maxX=Math.max(v.width,...l.blocks.map(b=>b.x+b.w),...(event.shapes||[]).map(b=>b.x+b.w));
  const maxY=Math.max(v.depth,...l.blocks.map(b=>b.y+b.h),...(event.shapes||[]).map(b=>b.y+b.h));
  const padding=3,fs=Math.min(1.2,Math.max(.55,v.width/60));
  const shapes=[...(event.shapes||[]),...state.candidate];
  const shapeSVG=shapes.map(s=>{const candidate=s.type==='candidate',selected=s.id===state.selectedShape;return `<g ${candidate?'':'class="svg-click" data-shape="'+esc(s.id)+'"'} transform="rotate(${s.rotation||0} ${s.x+s.w/2} ${s.y+s.h/2})"><rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx=".4" fill="${candidate?'#d4ad6d':s.type==='runway'?'#8392b0':'#6e7c99'}" fill-opacity="${candidate?.25:.85}" stroke="${selected?'#405aa8':candidate?'#bb8233':'#52617e'}" stroke-width="${selected?.3:.12}" ${candidate?'stroke-dasharray=".5 .4"':''}/><text x="${s.x+s.w/2}" y="${s.y+s.h/2}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.min(fs,s.h*.4,s.w/Math.max(5,s.label.length)*1.5)}" fill="${candidate?'#855d27':'#fff'}" pointer-events="none">${esc(s.label)}</text></g>`;}).join('');
  return `<svg id="seatmap" xmlns="http://www.w3.org/2000/svg" viewBox="${-padding} ${-padding} ${maxX+padding*2} ${maxY+padding*2}" role="img" aria-label="回答座席マップ" font-family="sans-serif">
  <rect x="${-padding}" y="${-padding}" width="${maxX+padding*2}" height="${maxY+padding*2}" fill="#f9fafc"/>
  <rect x="0" y="0" width="${v.width}" height="${v.depth}" rx=".2" fill="#fff" stroke="#b6c2d8" stroke-width=".13"/>
  <text x="${v.width/2}" y="-1.25" text-anchor="middle" fill="#66748b" font-size="${fs}">メインステージ側 / FRONT</text>
  <text x="${v.width/2}" y="${v.depth+1.55}" font-size="${fs*.9}" text-anchor="middle" fill="#8793a8">${v.width}m × ${v.depth}m</text>
  ${l.blocks.map(b=>`<g class="svg-click" data-block="${esc(b.name)}"><rect x="${b.x-.13}" y="${b.y-.13}" width="${b.w+.26}" height="${b.h+.26}" fill="none" stroke="#d1d9e7" stroke-width=".09" stroke-dasharray=".3 .2"/><text x="${b.x+b.w/2}" y="${b.y-.35}" text-anchor="middle" font-weight="bold" font-size="${fs}" fill="#51617a">${esc(b.name)}</text></g>`).join('')}
  ${rects.map(r=>{const size=Math.min(r.w,r.h)*.82;return `<rect x="${r.x+(r.w-size)/2}" y="${r.y+(r.h-size)/2}" width="${size}" height="${size}" rx=".055" class="svg-click" data-seat="${esc(r.block+'|'+r.row+'|'+r.seat)}" fill="${state.color?r.color:'#627bc8'}"><title>${esc(r.block)} ${r.row}列 ${r.seat}番 / ${r.count}件 / ${esc([...r.channels].map(x=>x||'未指定').join('・'))}</title></rect>`;}).join('')}
  ${shapesSVG}</svg>`;
}
function filters(){const e=current();return `<div class="filters"><label>公演日 <select id="date-filter">${opt('','全公演',state.date)}${e.dates.map(d=>opt(d,fmtDate(d),state.date)).join('')}</select></label><label>当選枠 <select id="channel-filter">${opt('*','すべて',state.channel)}${CHANNELS.map(c=>opt(c,c||'未指定',state.channel)).join('')}</select></label></div>`;}
function mapView(){
  const e=current(),v=venue(),l=layout(),rs=filtered(),unique=mergeSeats(rs),days=new Set(rs.map(r=>r.date));
  const shape=(e.shapes||[]).find(s=>s.id===state.selectedShape);
  return `<div class="stats"><div class="stat"><small>回答数（表示中）</small><strong>${fmt(rs.length)} <small>件</small></strong></div><div class="stat"><small>座席数（重複除外）</small><strong>${fmt(unique.length)} <small>席</small></strong></div><div class="stat"><small>回答ブロック</small><strong>${new Set(rs.map(r=>r.block)).size} <small>個</small></strong></div><div class="stat"><small>対象公演日</small><strong>${days.size} <small>/ ${e.dates.length}日</small></strong></div></div>
  <div class="map-layout"><section class="panel map-panel"><div class="panel-header"><div><h2>座席マップ</h2><p class="subtle">${esc(v.name)} · ${v.width} × ${v.depth} m</p></div><div class="actions">${button('更新','reload','tiny')}${button('PNG出力','export-image','tiny')}</div></div>
  <div class="panel-body toolbar">${filters()}<label class="check"><input id="color-toggle" type="checkbox" ${state.color?'checked':''}>当選枠で色分け</label></div>
  ${l.overflow?'<div class="notice" style="margin:0 12px 10px">会場サイズを超えるブロックがあります。会場設定またはブロック位置を確認してください。</div>':''}
  <div class="map-area">${svgMap()}</div>
  <div class="legend">${state.color?CHANNELS.map(c=>`<span><i style="background:${COLORS[c]}"></i>${c||'未指定'}</span>`).join('')+'<span><i style="background:#45566e"></i>複数枠</span>':'<span><i style="background:#627bc8"></i>回答あり</span>'}<span>□ 未回答は描画しない</span></div>
  </section><aside class="inspector">
  <section class="panel"><div class="panel-header"><h2>ステージ編集</h2></div><div class="panel-body stack">
  <button class="primary full" data-action="add-shape">＋ 図形を追加</button>
  <div class="shape-list">${(e.shapes||[]).map(s=>button(esc(s.label),'select-shape',s.id===state.selectedShape?'active':'',`data-id="${esc(s.id)}"`)).join('')||'<p class="caption">図形を追加してステージを配置できます。</p>'}</div>
  ${shape?`<form id="shape-edit" class="stack">${field('名称','label',shape.label,'text','required maxlength="60"')}${selectField('種類','type',Object.entries(types).filter(([k])=>k!=='candidate').map(([k,t])=>opt(k,t,shape.type)).join(''))}<div class="grid2">${field('左から (m)','x',shape.x,'number','min="0" step="0.1" required')}${field('前から (m)','y',shape.y,'number','min="0" step="0.1" required')}${field('幅 (m)','w',shape.w,'number','min="0.5" step="0.1" required')}${field('奥行 (m)','h',shape.h,'number','min="0.5" step="0.1" required')}</div>${field('回転 (°)','rotation',shape.rotation||0,'number','min="-360" max="360" step="1" required')}<div class="row"><button class="primary tiny" type="submit">適用</button>${button('削除','delete-shape','danger tiny')}</div></form>`:'<p class="caption">図形を選択すると位置・サイズ・回転を編集できます。マップ上でドラッグも可能です。</p>'}
  </div></section>
  <section class="panel"><div class="panel-header"><h2>ブロック調整</h2></div><div class="panel-body stack"><p class="caption">全公演の最大列・番号を使い、前詰めで自動配置。ブロックの位置・枠サイズを調整できます。</p><select id="block-select" aria-label="ブロックを選択"><option value="">ブロックを選択</option>${l.blocks.map(b=>opt(b.name,b.name,'')).join('')}</select><button data-action="edit-block" class="full">選択したブロックを編集</button>${button('自動配置に戻す','reset-blocks','ghost tiny')}</div></section>
  <section class="panel"><div class="panel-header"><h2>空白エリア推測</h2></div><div class="panel-body stack"><p class="caption">回答のない広い領域を候補表示。ステージがあることを保証するものではありません。</p>${button('空白候補を表示','predict','full')}${state.candidate.length?`<p class="caption">${state.candidate.length}件の空白候補を表示中</p>${button('候補を非表示','clear-predict','ghost tiny')}` :''}</div></section>
  </aside></div>`;
}
function responsesView(){
  const term=state.search.toLowerCase();const rs=filtered().filter(r=>!term||[r.date,r.block,r.row,r.seat,r.channel].join(' ').toLowerCase().includes(term)).sort((a,b)=>b.date.localeCompare(a.date)||compareBlocks(a.block,b.block)||a.row-b.row||a.seat-b.seat);
  const pages=Math.max(1,Math.ceil(rs.length/30));state.page=Math.min(pages,state.page);const list=rs.slice((state.page-1)*30,state.page*30);
  return `<section class="panel"><div class="panel-header"><div><h2>回答一覧</h2><p class="subtle">${fmt(rs.length)}件</p></div><div class="actions">${button('CSV取込','import')}${button('CSV出力','export-csv')}${button('＋ 手動登録','add-response','primary')}</div></div><div class="panel-body toolbar">${filters()}<input id="response-search" value="${esc(state.search)}" placeholder="ブロック・列・番号を検索" aria-label="回答検索" style="max-width:240px"><input id="file-input" type="file" accept=".csv,text/csv" hidden></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>参加日</th><th>ブロック</th><th>列</th><th>番号</th><th>当選枠</th><th>操作</th></tr></thead><tbody>${list.map(r=>`<tr><td>${fmtDate(r.date)}</td><td><b>${esc(r.block)}</b></td><td>${r.row}</td><td>${r.seat}</td><td><span class="tag" style="color:${COLORS[r.channel]}">${esc(r.channel||'未指定')}</span></td><td>${button('編集','edit-response','tiny',`data-id="${esc(r.id)}"`)} ${button('削除','delete-response','tiny danger',`data-id="${esc(r.id)}"`)}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">回答がありません</td></tr>'}</tbody></table></div>
  <div class="pager">${button('前へ','prev-page','tiny',state.page===1?'disabled':'')}<span>${state.page} / ${pages}</span>${button('次へ','next-page','tiny',state.page===pages?'disabled':'')}</div></section>`;
}
function settingsView(){const e=current(),v=venue();return `<div class="settings stack"><section class="panel"><div class="panel-header"><h2>公演情報</h2>${button('編集','edit-event')}</div><div class="panel-body stack"><div class="grid2"><div><p class="subtle">アーティスト</p><b>${esc(e.artist)}</b></div><div><p class="subtle">コンサート</p><b>${esc(e.title)}</b></div><div><p class="subtle">会場</p><b>${esc(v?.name)}</b></div><div><p class="subtle">公演日</p><b>${e.dates.map(fmtDate).join(' / ')}</b></div></div></div></section><section class="panel"><div class="panel-header"><h2>回答フォーム</h2><span class="tag ${e.formOpen?'open':''}">${e.formOpen?'受付中':'停止中'}</span></div><div class="panel-body stack"><p>URLを共有すると、ログインなしで座席情報を回答できます。回答一覧・座席マップは管理者限定です。</p><input readonly id="form-url" value="${esc(formURL())}" aria-label="回答URL"><div class="actions">${button('URLをコピー','copy-link','primary')}${button('フォームを開く','open-form')}${button(e.formOpen?'回答受付を停止':'回答受付を開始','toggle-open',e.formOpen?'danger':'')}</div><p class="caption">受付開始前に公開設定とApp Checkを確認してください。無料プランの上限を超えるとサービスが制限される可能性があります。ローカルプレビューではURLを別端末に共有できません。</p></div></section></div>`;}
function venuesView(){return `<div class="section-head"><div><h2>会場管理</h2><p>アリーナの寸法と座席ピッチを登録します。</p></div>${button('＋ 会場を登録','new-venue','primary')}</div><div class="venue-grid">${state.venues.map(v=>`<div class="venue-card"><h3>${esc(v.name)}</h3><div class="venue-metrics"><div>アリーナ幅<b>${v.width} m</b></div><div>アリーナ奥行<b>${v.depth} m</b></div><div>横ブロック数<b>${v.columns}</b></div><div>ブロック間隔<b>${v.gap} m</b></div></div>${button('設定を編集','edit-venue','',`data-id="${esc(v.id)}"`)}</div>`).join('')||'<div class="panel empty">会場を登録してください</div>'}</div>`;}
function render(){
  const e=current(),v=venue();
  app.innerHTML=`<div class="shell"><aside class="sidebar">${brand()}<div class="side-title">コンサート ${button('＋','new-event','tiny','aria-label="公演を登録"')}</div><nav class="navlist">${state.events.map(x=>`<button class="navitem ${x.id===state.eventId&&state.tab!=='venues'?'active':''}" data-action="event" data-id="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.artist)} · ${x.dates.length}公演</small></button>`).join('')||'<p class="caption">登録済み公演はありません</p>'}</nav>${button('会場管理','venues','navlink '+(state.tab==='venues'?'active':''))}<div class="sidebar-foot"><div class="statusline"><span class="statusdot ${state.store.demo?'demo':''}"></span>${state.store.demo?'ローカルプレビュー':'Firebase 接続中'}</div><span>管理者 · v0.1.0</span>${state.store.demo?'':button('ログアウト','logout','tiny')}</div></aside>
  <main class="main"><div class="topline"><div><p class="breadcrumb">${state.tab==='venues'?'設定 / 会場':'コンサート / 管理画面'}</p><h1>${state.tab==='venues'?'会場管理':esc(e?.title||'コンサート管理')}</h1>${e&&state.tab!=='venues'?`<p class="date-caption">${esc(e.artist)} · ${esc(v?.name||'未設定')} · ${e.dates.length}公演</p>`:''}</div><div class="actions">${e&&state.tab!=='venues'?`${button(e.formOpen?'受付中':'受付停止中','toggle-open',e.formOpen?'':'ghost')}${button('回答URL','copy-link','primary')}`:''}</div></div>
  ${state.store.demo?'<div class="notice">ローカルプレビューです。サンプル座席データは架空で、Firebase未接続です。実際の回答の共有はできません。</div>':''}
  ${state.tab==='venues'?venuesView():e&&v?`<nav class="tabs">${[['map','座席マップ'],['responses','回答一覧'],['settings','公演設定']].map(([k,t])=>button(t,'tab',state.tab===k?'active':'',`data-tab="${k}"`)).join('')}</nav>${state.tab==='responses'?responsesView():state.tab==='settings'?settingsView():mapView()}`:`<section class="panel empty"><h2>公演を登録しましょう</h2><p>会場と公演日を登録すると座席マップを作成できます。</p><div class="actions" style="justify-content:center;margin-top:16px">${button('会場を登録','new-venue')}${button('公演を登録','new-event','primary')}</div></section>`}
  </main></div>`;
  setupDrag();
}
function formURL(){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('form',state.eventId);return url.toString();}
function editVenue(v=null){
  const x=v||{name:'',width:50,depth:40,columns:6,gap:2,rowGap:2,seatWidth:.5,rowPitch:.8,front:5};
  openModal(v?'会場設定':'会場を登録',`${field('会場名','name',x.name,'text','required maxlength="100"')}<div class="grid2">${field('アリーナ幅 (m)','width',x.width,'number','min="5" max="300" step="0.1" required')}${field('アリーナ奥行 (m)','depth',x.depth,'number','min="5" max="300" step="0.1" required')}${field('横ブロック数（A・B…形式）','columns',x.columns,'number','min="1" max="30" required')}${field('横ブロック間隔 (m)','gap',x.gap,'number','min="0" max="20" step="0.1" required')}${field('縦ブロック間隔 (m)','rowGap',x.rowGap,'number','min="0" max="20" step="0.1" required')}${field('前方余白 (m)','front',x.front,'number','min="0" max="100" step="0.1" required')}${field('座席幅 (m)','seatWidth',x.seatWidth,'number','min="0.2" max="2" step="0.01" required')}${field('列間隔 (m)','rowPitch',x.rowPitch,'number','min="0.3" max="3" step="0.01" required')}</div><p class="caption">寸法は実測値が分からない場合に仮の値で設定し、後から調整できます。</p>`,async fd=>{await state.store.putVenue({...normalizeVenue(Object.fromEntries(fd)),id:x.id||uid()});await refresh();toast('会場を保存しました');});
}
function editEvent(e=null){
  if(!state.venues.length){toast('先に会場を登録してください');editVenue();return;}
  const x=e||{artist:'',title:'',venueId:state.venues[0].id,dates:[],formOpen:false,overrides:{},shapes:[]};
  openModal(e?'公演情報を編集':'公演を登録',`${field('アーティスト','artist',x.artist,'text','required maxlength="100"')}${field('コンサート名','title',x.title,'text','required maxlength="100"')}${selectField('会場','venueId',state.venues.map(v=>opt(v.id,v.name,x.venueId)).join(''))}<label class="field"><span>公演日（1行に1日・YYYY-MM-DD）</span><textarea name="dates" rows="4" placeholder="2027-01-09&#10;2027-01-10" required>${esc(x.dates.join('\n'))}</textarea></label><label class="check"><input name="formOpen" type="checkbox" ${x.formOpen?'checked':''}>回答受付を開始する</label>`,async fd=>{
    const artist=String(fd.get('artist')).trim(),title=String(fd.get('title')).trim(),dates=[...new Set(String(fd.get('dates')).split(/[\s,、]+/).filter(Boolean))].sort();
    if(!artist||!title||!dates.length||dates.length>60||dates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||isNaN(Date.parse(d))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d))throw Error('公演情報と日付を正しく入力してください（最大60日）');
    if(e&&state.responses.some(r=>!dates.includes(r.date)))throw Error('回答済みの公演日は削除できません');
    const id=x.id||uid();await state.store.putEvent({...x,id,artist,title,venueId:String(fd.get('venueId')),dates,formOpen:fd.has('formOpen')});state.tab='map';state.selectedShape='';state.date='';state.channel='*';await refresh(id);toast('公演を保存しました');
  });
}
function responseFields(dates,r={}){return `${selectField('参加日 <span class="req">必須</span>','date',dates.map(d=>opt(d,fmtDate(d),r.date||dates[0])).join(''))}${field('ブロック <span class="req">必須</span>','block',r.block||'','text','required maxlength="10" placeholder="例：A または A1" autocapitalize="characters"')}<div class="grid2">${field('列 <span class="req">必須</span>','row',r.row||'','number','min="1" max="200" required placeholder="例：5"')}${field('番号 <span class="req">必須</span>','seat',r.seat||'','number','min="1" max="300" required placeholder="例：12"')}</div>${selectField('当選枠（任意）','channel',CHANNELS.map(c=>opt(c,c||'選択しない',r.channel||'')).join(''))}`;}
function editResponse(r=null){
  const e=current();openModal(r?'回答を編集':'回答を登録',responseFields(e.dates,r||{}),async fd=>{const norm=normalizeResponse(Object.fromEntries(fd),e.dates);await state.store.putResponses(e.id,[{...norm,id:r?.id||uid(),createdAt:Date.now()}]);await loadResponses();toast('回答を保存しました');});
}
function editBlock(name){
  const b=layout().blocks.find(x=>x.name===name);if(!b){toast('ブロックを選択してください');return;}
  openModal(name+' ブロック調整',`<p class="caption">現在の回答最大値：${b.observedRows}列・${b.observedSeats}番。未回答の座席自体は描画されません。</p><div class="grid2">${field('列数','rows',b.rows,'number',`required min="${Math.max(1,b.observedRows)}" max="200"`)}${field('番号数','seats',b.seats,'number',`required min="${Math.max(1,b.observedSeats)}" max="300"`)}${field('左から (m)','x',b.x.toFixed(2),'number','min="0" step="0.01" required')}${field('前から (m)','y',b.y.toFixed(2),'number','min="0" step="0.01" required')}</div>`,async fd=>{const e=current();const o=Object.fromEntries([...fd].map(([k,v])=>[k,Number(v)]));await saveEvent({...e,overrides:{...e.overrides,[b.name]:o}});toast('ブロックを調整しました');});
}
function addShape(){
  const v=venue(),e=current();openModal('ステージ図形を追加',`${selectField('種類','type',Object.entries(types).filter(([k])=>k!=='candidate').map(([k,t])=>opt(k,t,'main')).join(''))}${field('名称（省略可）','label','','text','maxlength="60"')}<div class="grid2">${field('左から (m)','x',Math.round(v.width*.25),'number','min="0" step="0.1" required')}${field('前から (m)','y',1,'number','min="0" step="0.1" required')}${field('幅 (m)','w',Math.round(v.width*.5),'number','min="0.5" step="0.1" required')}${field('奥行 (m)','h',4,'number','min="0.5" step="0.1" required')}</div>`,async fd=>{const s=shapeData(fd,{id:uid(),rotation:0});state.selectedShape=s.id;await saveEvent({...e,shapes:[...(e.shapes||[]),s]});toast('図形を追加しました');});
}
function shapeData(fd,base){const v=venue(),type=String(fd.get('type'));return {...base,type,label:String(fd.get('label')).trim()||types[type],x:num(fd.get('x'),0,v.width),y:num(fd.get('y'),0,v.depth),w:num(fd.get('w'),.5,v.width),h:num(fd.get('h'),.5,v.depth),rotation:fd.has('rotation')?num(fd.get('rotation'),-360,360):base.rotation||0};}
async function importCSV(file){
  if(!file)return;
  if(file.size>5*1024*1024)throw Error('5MB以下のCSVを選択してください');
  const e=current(),rows=parseCSV(await file.text());if(rows.length>5000)throw Error('一度に取り込めるのは5,000件までです');
  const existing=new Set(state.responses.map(responseKey)),valid=[],invalid=[];let duplicates=0;
  for(const r of rows){try{const n=normalizeResponse(r.data,e.dates),k=responseKey(n);if(existing.has(k)){duplicates++;continue;}existing.add(k);valid.push({...n,id:uid(),createdAt:Date.now()});}catch(err){invalid.push(r.line+'行目：'+err.message);}}
  openModal('CSV取り込み確認',`<div class="grid3"><div>登録 <b>${valid.length}</b>件</div><div>重複 <b>${duplicates}</b>件</div><div>不正 <b>${invalid.length}</b>件</div></div><p class="caption">同一公演日・ブロック・列・番号の重複はスキップします。既存の回答は上書きしません。</p>${invalid.length?`<div class="notice">${invalid.slice(0,10).map(esc).join('<br>')}${invalid.length>10?'…':''}</div>`:''}`,async()=>{if(valid.length)await state.store.putResponses(e.id,valid);if(current()?.id===e.id)await loadResponses();toast(valid.length+'件を登録しました');},'取り込む');
}
function exportImage(){
  const svg=$('#seatmap');if(!svg)return;const blob=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),img=new Image();
  img.onload=()=>{const vb=svg.viewBox.baseVal;const c=document.createElement('canvas');c.width=2000;c.height=Math.round(c.width*vb.height/vb.width);c.getContext('2d').drawImage(img,0,0,c.width,c.height);c.toBlob(b=>{if(b)download('diamond-stage-map.png',b);else toast('画像を生成できませんでした');});URL.revokeObjectURL(url);};img.onerror=()=>{URL.revokeObjectURL(url);toast('画像を生成できませんでした');};img.src=url;
}
function setupDrag(){
  const svg=$('#seatmap');if(!svg)return;let drag=null;
  const pt=e=>{const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());};
  svg.addEventListener('pointerdown',e=>{const g=e.target.closest('[data-shape]');if(!g||e.button!==0)return;const s=current().shapes.find(x=>x.id===g.dataset.shape);if(!s)return;e.preventDefault();const p=pt(e);drag={g,s,p,dx:0,dy:0};svg.setPointerCapture(e.pointerId);});
  svg.addEventListener('pointermove',e=>{if(!drag)return;const p=pt(e),v=venue();drag.dx=Math.max(-drag.s.x,Math.min(v.width-drag.s.x,p.x-drag.p.x));drag.dy=Math.max(-drag.s.y,Math.min(v.depth-drag.s.y,p.y-drag.p.y));const s=drag.s;drag.g.setAttribute('transform',`translate(${drag.dx} ${drag.dy}) rotate(${s.rotation||0} ${s.x+s.w/2} ${s.y+s.h/2})`);});
  svg.addEventListener('pointerup',async()=>{if(!drag)return;const {s,dx,dy}=drag;drag=null;state.selectedShape=s.id;const e=current();try{if(Math.abs(dx)+Math.abs(dy)>.02)await saveEvent({...e,shapes:e.shapes.map(x=>x.id===s.id?{...x,x:Math.round((x.x+dx)*10)/10,y:Math.round((x.y+dy)*10)/10}:x)});else render();}catch(err){fail(err);render();}});
  svg.addEventListener('pointercancel',()=>{drag=null;render();});
  svg.addEventListener('click',e=>{const block=e.target.closest('[data-block]');if(block)editBlock(block.dataset.block);const rect=e.target.closest('[data-seat]');if(rect){const [b,r,s]=rect.dataset.seat.split('|');toast(b+'・'+r+'列 '+s+'番');}});
}
async function doAction(action,el){
  const e=current();
  switch(action){
    case'close':modal.close();break;
    case'event':await changeEvent(el.dataset.id);break;
    case'tab':state.tab=el.dataset.tab;state.page=1;render();break;
    case'venues':state.tab='venues';render();break;
    case'new-venue':editVenue();break;
    case'edit-venue':editVenue(state.venues.find(v=>v.id===el.dataset.id));break;
    case'new-event':editEvent();break;
    case'edit-event':editEvent(e);break;
    case'reload':await loadResponses();toast('回答を更新しました');break;
    case'add-response':editResponse();break;
    case'edit-response':editResponse(state.responses.find(r=>r.id===el.dataset.id));break;
    case'delete-response':if(confirm('この回答を削除しますか？')){await state.store.deleteResponse(e.id,el.dataset.id);await loadResponses();toast('回答を削除しました');}break;
    case'import':$('#file-input').click();break;
    case'export-csv':download('diamond-stage-responses.csv',new Blob([toCSV(filtered())],{type:'text/csv;charset=utf-8'}));break;
    case'export-image':exportImage();break;
    case'prev-page':state.page--;render();break;
    case'next-page':state.page++;render();break;
    case'toggle-open':if(confirm(e.formOpen?'回答受付を停止しますか？':'回答受付を開始しますか？')){await saveEvent({...e,formOpen:!e.formOpen});toast(e.formOpen?'受付を停止しました':'受付を開始しました');}break;
    case'copy-link':openModal('回答フォームURL',`<input id="share-link" value="${esc(formURL())}" readonly><p class="caption">${e.formOpen?'受付中':'現在は受付停止中です。'}${state.store.demo?' ローカルプレビューは別端末へ共有できません。':''}</p>`,async()=>{if(navigator.clipboard){try{await navigator.clipboard.writeText(formURL());toast('URLをコピーしました');return;}catch{}}const i=$('#share-link');i.select();toast('選択したURLをコピーしてください');return false;},'コピー');break;
    case'open-form':window.open(formURL(),'_blank','noopener');break;
    case'add-shape':addShape();break;
    case'select-shape':state.selectedShape=el.dataset.id;render();break;
    case'delete-shape':if(confirm('選択中の図形を削除しますか？')){const id=state.selectedShape;state.selectedShape='';await saveEvent({...e,shapes:e.shapes.filter(s=>s.id!==id)});}break;
    case'edit-block':editBlock($('#block-select').value);break;
    case'reset-blocks':if(confirm('すべてのブロック調整を解除しますか？'))await saveEvent({...e,overrides:{}});break;
    case'predict':state.candidate=predictEmptyAreas(seatRects(filtered(),layout(),venue()),venue());render();if(!state.candidate.length)toast('候補を出せる十分な回答がありません');break;
    case'clear-predict':state.candidate=[];render();break;
    case'login':await state.store.signIn();break;
    case'logout':await state.store.signOut();break;
  }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)doAction(el.dataset.action,el).catch(fail);});
document.addEventListener('change',e=>{const id=e.target.id;if(id==='date-filter'){state.date=e.target.value;state.page=1;state.candidate=[];render();}if(id==='channel-filter'){state.channel=e.target.value;state.page=1;state.candidate=[];render();}if(id==='color-toggle'){state.color=e.target.checked;render();}if(id==='file-input'){importCSV(e.target.files[0]).catch(fail);e.target.value='';}});
document.addEventListener('input',e=>{if(e.target.id==='response-search'){state.search=e.target.value;state.page=1;const pos=e.target.selectionStart;render();const i=$('#response-search');i.focus();i.setSelectionRange(pos,pos);}});
document.addEventListener('submit',e=>{if(e.target.id==='shape-edit'){e.preventDefault();const event=current(),s=event.shapes.find(s=>s.id===state.selectedShape);const changed=shapeData(new FormData(e.target),s);saveEvent({...event,shapes:event.shapes.map(x=>x.id===s.id?changed:x)}).then(()=>toast('図形を更新しました')).catch(fail);}});
function login(user,allowed){app.innerHTML=`<div class="login"><section class="panel">${brand()}<h1>管理者ログイン</h1><p>${user&&!allowed?'このアカウントには管理者権限がありません。Firebaseで管理者UIDを登録してください。':'Googleアカウントでログインしてください。'}</p>${user?`<p>UID: ${esc(user.uid)}</p>${button('ログアウト','logout')}`:button('Googleでログイン','login','primary')}</section></div>`;}
async function publicForm(id){
  let form;try{form=await state.store.getForm(id);}catch(e){console.error(e);}
  const header=`<div class="form-page">${brand()}`;
  if(!form?.open){app.innerHTML=header+'<section class="panel empty"><h2>回答受付は終了しました</h2><p>URLまたは受付状況をご確認ください。</p></section></div>';return;}
  app.innerHTML=header+`<section class="panel"><p class="subtle">${esc(form.artist)}</p><h1>${esc(form.title)}</h1><p class="subtle">${esc(form.venue)}</p><h2 style="margin-top:19px">座席情報の回答</h2><p class="subtle">お手元のチケットを確認し、座席情報を入力してください。名前や連絡先の入力は不要です。</p>${state.store.demo?'<div class="notice" style="margin-top:12px">ローカルデモ：この端末のみに保存されます。</div>':''}<form id="public-form" class="stack">${responseFields(form.dates)}<p class="caption">回答は管理者のみが閲覧します。</p><button type="submit" class="primary">回答を送信する</button></form></section></div>`;
  $('#public-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type=submit]');b.disabled=true;b.textContent='送信中…';try{const r=normalizeResponse(Object.fromEntries(new FormData(f)),form.dates);await state.store.submit(id,r);app.innerHTML=header+'<section class="panel empty"><h2>回答を受け付けました</h2><p>ご協力ありがとうございます。</p><button id="answer-again" class="primary" style="margin-top:18px">別の座席を回答する</button></section></div>';$('#answer-again').onclick=()=>publicForm(id);}catch(err){fail(err);b.disabled=false;b.textContent='回答を送信する';}};
}
(async()=>{try{state.store=await createStore();const form=new URL(location.href).searchParams.get('form');if(form!==null){if(!/^[a-zA-Z0-9-]{1,64}$/.test(form)){app.innerHTML='<main class="loading">無効なURLです。</main>';return;}await publicForm(form);return;}state.store.authState(async(user,allowed)=>{state.user=user;if(!allowed){login(user,allowed);return;}try{await refresh();}catch(err){fail(err);app.innerHTML=`<main class="loading">データの読み込みに失敗しました。Firebaseの設定をご確認ください。<p>${esc(err.message)}</p></main>`;}});}catch(err){console.error(err);app.innerHTML=`<main class="loading">初期化できませんでした。Firebase設定またはネットワークをご確認ください。<p>${esc(err.message)}</p></main>`;}})();
