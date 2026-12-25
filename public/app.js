import {CHANNELS,COLORS,uid,normalizeResponse,normalizeVenue,seatRects,responseKey,parseCSV,toCSV,compareBlocks,normalizeGrid,autoLayout,blockTransform,moveBlocks,clampMove,rotateBlocks,alignBlocks,resetPlacement,filterConcerts} from './core.js?v=0.1.7';
import {createStore} from './store.js?v=0.1.7';
const $=s=>document.querySelector(s), app=$('#app'),modal=$('#modal'),body=$('#modal-body');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opt=(value,text,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(text)}</option>`;
const fmt=n=>Number(n).toLocaleString('ja-JP');
const fmtDate=d=>d.replaceAll('-','/');
const field=(label,name,value,type='text',extra='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const selectField=(label,name,opts)=>`<label class="field"><span>${label}</span><select name="${name}">${opts}</select></label>`;
const button=(label,act,cls='',extra='')=>`<button type="button" class="${cls}" data-action="${act}" ${extra}>${label}</button>`;
const brand=()=>'<div class="brand"><div class="diamond" aria-hidden="true">◇</div><div><strong>StageMaker</strong><small>Alamerl</small></div></div>';
const state={store:null,user:null,events:[],venues:[],eventId:'',responses:[],tab:'map',date:'',channel:'*',mode:'seat',guides:true,missingGuides:false,zoom:100,authEpoch:0,page:1,search:'',eventSearch:'',busy:false};
let editor=null, layoutSaving=false;
let toastId=0;
const selectedBlocks=()=>layout()?.blocks.filter(b=>editor?.selected.has(b.name))||[];
function beginLayout(){
  if(editor||!layout()?.blocks.length)return;
  editor={eventId:state.eventId,overrides:structuredClone(current().overrides||{}),selected:new Set(),multi:false,pan:false,dirty:false};
  render();
}
function updateDraft(overrides){
  if(!editor||layoutSaving||overrides===editor.overrides)return;
  editor.overrides=overrides;editor.dirty=true;render();
}
function discardLayout(ask=true){
  if(!editor)return true;
  if(layoutSaving)return false;
  if(ask&&editor.dirty&&!confirm('保存していない配置変更を破棄しますか？'))return false;
  editor=null;return true;
}
async function commitLayout(){
  if(!editor||layoutSaving)return;
  if(!editor.dirty){editor=null;render();return;}
  const draft=editor,epoch=state.authEpoch;
  layoutSaving=true;render();
  try {
    await state.store.putLayout(draft.eventId,draft.overrides);
    if(epoch!==state.authEpoch||editor!==draft)return;
    state.events=state.events.map(e=>e.id===draft.eventId?{...e,overrides:draft.overrides}:e);
    editor=null;toast('ブロック配置を保存しました');
  }finally{if(epoch===state.authEpoch){layoutSaving=false;render();}}
}
function selectBlock(name,toggle=false){
  if(!editor||layoutSaving||!layout()?.blocks.some(b=>b.name===name))return;
  if(toggle){if(editor.selected.has(name))editor.selected.delete(name);else editor.selected.add(name);}
  else editor.selected=new Set([name]);
  render();
}

function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastId);toastId=setTimeout(()=>t.classList.remove('show'),4500);}
function fail(e){console.error(e);toast(e?.message||'処理に失敗しました');}
function errorHint(error){
  const code=String(error?.code||'');
  const hints={
    'auth/unauthorized-domain':'Firebase Authentication の承認済みドメインに、このサイトのホスト名（例：ユーザー名.github.io）を追加してください。',
    'auth/popup-blocked':'ブラウザのポップアップブロックを解除して、もう一度Googleでログインしてください。',
    'auth/popup-closed-by-user':'Googleログインの画面が閉じられました。もう一度ログインしてください。',
    'auth/network-request-failed':'認証サーバーに接続できません。ネットワークや拡張機能を確認してください。',
    'permission-denied':'Firestoreのセキュリティルールと、adminsコレクションに登録したUIDを確認してください。ルールを公開に変更する必要はありません。',
    'unavailable':'Firestoreに接続できません。通信状況、Firebaseプロジェクト、App Checkの設定を確認してください。',
    'stage/config':'public/firebase-config.js のWebアプリ構成情報を確認してください。',
    'stage/timeout':'通信が所定時間内に完了しませんでした。再読み込み後も発生する場合は、表示された処理名を確認してください。'
  };
  return hints[code]||'ネットワーク、Firebaseの構成情報、Authentication、Firestoreの設定をご確認ください。';
}
function showLoading(title,detail=''){app.innerHTML=`<div class="login"><section class="panel boot-panel">${brand()}<div class="boot-spinner" role="status" aria-label="読み込み中"></div><h1>${esc(title)}</h1>${detail?`<p>${esc(detail)}</p>`:''}<p class="caption">通常は数秒で完了します。通信に時間がかかる場合はエラー内容を表示します。</p></section></div>`;}
function showFailure(error,user=null,title='接続に失敗しました'){
  console.error(error);
  const code=error?.code||'',msg=error?.message||String(error||'不明なエラー');
  app.innerHTML=`<div class="login"><section class="panel boot-panel">${brand()}<h1>${esc(title)}</h1><p>${esc(errorHint(error))}</p><div class="connection-detail" role="alert">${code?`<b>${esc(code)}</b><br>`:''}${esc(msg)}</div><div class="stack" style="margin-top:16px">${button('再読み込み','restart','primary')}${user&&state.store?button('ログアウト','logout'):''}</div></section></div>`;
}
function current(){return state.events.find(e=>e.id===state.eventId);}
function rawVenue(){return state.venues.find(v=>v.id===current()?.venueId);}
let geometryCache=null;
function geometry(){
  const event=current(),raw=rawVenue();if(!event||!raw)return null;
  const overrides=editor?.eventId===event.id?editor.overrides:event.overrides;
  if(geometryCache?.event===event&&geometryCache.raw===raw&&geometryCache.responses===state.responses&&geometryCache.overrides===overrides)return geometryCache.value;
  const value=autoLayout(state.responses,raw,overrides||{},event.grid||{});
  geometryCache={event,raw,responses:state.responses,overrides,value};return value;
}
function venue(){return geometry()?.venue;}
function filtered(){return state.responses.filter(r=>(!state.date||r.date===state.date)&&(state.channel==='*'||r.channel===state.channel));}
function download(name,blob){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function openModal(title,content,handler,submit='保存'){body.innerHTML=`<h2>${esc(title)}</h2><form id="modal-form" class="stack">${content}<div class="dialog-actions">${button('キャンセル','close')}<button type="submit" class="primary">${submit}</button></div></form>`;if(!modal.open)modal.showModal();$('#modal-form').onsubmit=async(e)=>{e.preventDefault();const form=e.currentTarget;const submitBtn=form.querySelector('[type=submit]');submitBtn.disabled=true;try{if(await handler(new FormData(form),form)!==false)modal.close();}catch(err){fail(err);}finally{submitBtn.disabled=false;}};}
async function refresh(preferred=state.eventId,epoch=state.authEpoch){const [vs,es]=await Promise.all([state.store.listVenues(),state.store.listEvents()]);if(epoch!==state.authEpoch)return;state.venues=vs.sort((a,b)=>a.name.localeCompare(b.name,'ja'));state.events=es.sort((a,b)=>(b.dates?.[0]||'').localeCompare(a.dates?.[0]||''));state.eventId=state.events.some(e=>e.id===preferred)?preferred:state.events[0]?.id||'';await loadResponses();}
let responseLoad=0;
async function loadResponses(){const ticket=++responseLoad,id=state.eventId,epoch=state.authEpoch;const rows=id?await state.store.listResponses(id):[];if(ticket!==responseLoad||id!==state.eventId||epoch!==state.authEpoch)return;state.responses=rows;if(!current()?.dates.includes(state.date))state.date='';try{render();}catch(err){throw new Error('座席画面の描画エラー: '+err.message,{cause:err});}}
async function saveEvent(e){await state.store.putEvent(e);state.events=state.events.map(x=>x.id===e.id?e:x);render();}
async function changeEvent(id){
  if(state.busy||!state.events.some(e=>e.id===id))return;
  const epoch=state.authEpoch,previous=state.eventId;
  state.busy=true;state.eventId=id;state.tab='map';state.date='';state.channel='*';state.search='';state.page=1;state.mode='seat';state.zoom=100;state.eventSearch='';
  showLoading('公演を読み込んでいます');
  try{await loadResponses();}
  catch(err){if(epoch===state.authEpoch){state.eventId=previous;await loadResponses().catch(()=>showFailure(err,state.user));fail(err);}}
  finally{if(epoch===state.authEpoch)state.busy=false;}
}
function eventLabel(e){
  const name=state.venues.find(v=>v.id===e.venueId)?.name||'会場未設定';
  return [e.title,name,e.artist,(e.dates||[])[0],e.deletionPending?'削除途中':''].filter(Boolean).join(' / ');
}
function eventOptions(){
  const matches=filterConcerts(state.events,state.venues,state.eventSearch);
  const selected=current();
  const outside=selected&&!matches.some(e=>e.id===selected.id);
  const currentOption=outside?opt(selected.id,'選択中：'+eventLabel(selected),state.eventId):'';
  const options=matches.map(e=>opt(e.id,eventLabel(e),state.eventId)).join('');
  return {html:currentOption+options+(!matches.length?'<option value="" disabled'+(!selected?' selected':'')+'>該当する公演はありません</option>':''),count:matches.length};
}
function concertPicker(){
  const e=current(),options=eventOptions();
  return `<div class="concert-picker"><label class="caption" for="event-search">公演検索</label><input id="event-search" type="search" value="${esc(state.eventSearch)}" placeholder="公演名・会場・日付" autocomplete="off" ${state.events.length?'':'disabled'}><label class="caption" for="event-select">公演を選択</label><select id="event-select" ${state.events.length?'':'disabled'}>${options.html}</select><p class="caption" id="event-count" aria-live="polite">${options.count} / ${state.events.length}件</p>${e?`<div class="selected-concert"><b>${esc(e.title)}</b><span>${esc(state.venues.find(v=>v.id===e.venueId)?.name||'会場未設定')}</span><small>${esc(e.artist)} · ${e.dates.length}公演${e.deletionPending?' · 削除途中':''}</small></div>${state.tab==='venues'?button('選択中の公演を開く','event','full tiny',`data-id="${esc(e.id)}"`):''}`:''}</div>`;
}
function updateEventSearch(value){
  state.eventSearch=value;const options=eventOptions(),select=$('#event-select'),count=$('#event-count');
  if(select)select.innerHTML=options.html;
  if(count)count.textContent=options.count+' / '+state.events.length+'件';
}
async function removeEvent(e){
  if(!e||state.busy)return;
  const name=state.venues.find(v=>v.id===e.venueId)?.name||'会場未設定';
  if(!confirm(`「${e.title}」（${name}）を完全に削除しますか？\nこの公演の回答・座席配置も削除され、回答URLは無効になります。\n会場と他の公演は残ります。元に戻せません。`))return;
  const epoch=state.authEpoch;state.busy=true;
  showLoading('公演を削除しています','回答受付を停止し、関連する回答データを削除しています。完了まで画面を閉じないでください。');
  let removed=false;
  try{
    await state.store.deleteEvent(e.id);removed=true;
    if(epoch!==state.authEpoch)return;
    state.eventSearch='';state.date='';state.channel='*';state.tab='map';
    await refresh('',epoch);toast('公演を削除しました');
  }catch(err){
    if(epoch!==state.authEpoch)return;
    try{await refresh(removed?'':e.id,epoch);}
    catch(refreshError){showFailure(refreshError,state.user,removed?'公演は削除されましたが一覧を更新できませんでした':'削除状況を確認できませんでした');return;}
    console.error(err);
    toast(removed?'公演は削除されました。表示を更新してください。':'公演の削除が完了しませんでした。公演設定から再試行してください。'+(err?.message?' '+err.message:''));
  }finally{if(epoch===state.authEpoch)state.busy=false;}
}
function pendingDeletionView(e){
  return `<section class="panel empty"><h2>公演の削除が途中です</h2><p>回答受付は停止しています。残っている回答と公演情報の削除を再試行してください。</p><div class="actions" style="justify-content:center;margin-top:16px">${button('削除を再試行','delete-event','danger')}</div></section>`;
}
function layout(){return geometry()?.layout;}
function svgMap(l=layout(),rects=seatRects(filtered(),l,venue())){
  const v=venue(),blockMode=state.mode==='block',colorMode=state.mode==='channel';
  const extra=editor?Math.max(6,l.slotW,l.slotH):0;
  const maxX=v.width+extra,maxY=v.depth+extra;
  const padding=Math.max(2,v.gap*.5,v.rowGap*.5),fs=Math.min(.85,Math.max(.45,v.seatWidth*.95));
  const axisSize=Math.min(v.seatWidth*.42,v.rowPitch*.35,.55);
  const counts=new Map(),byBlock=new Map();
  for(const r of rects){counts.set(r.block,(counts.get(r.block)||0)+1);if(!byBlock.has(r.block))byBlock.set(r.block,[]);byBlock.get(r.block).push(r);}
  const maxCount=Math.max(1,...counts.values());
  const visibleGuides=l.slots.filter(b=>state.missingGuides||(counts.get(b.name)||0)>0||(editor&&b.observed));
  const actualGuides=visibleGuides.filter(b=>b.observed);
  const axisCount=actualGuides.reduce((n,b)=>n+b.rows+b.seats,0);
  const labelStep=Math.max(1,Math.ceil(axisCount/18000));
  const guideSVG=visibleGuides.map(b=>{
    const count=counts.get(b.name)||0,active=count>0,opacity=(blockMode&&active)?(.32+.53*count/maxCount):0;
    const labelX=b.w/2,labelY=-Math.max(.24,axisSize*.85);
    const outline=b.observed?'#c9d4e5':'#e4e8ef';
    const nameColor=active?'#405b90':b.observed?'#718099':'#aab3c1';
    const labelNumbers=state.guides&&b.observed&&!blockMode;
    let numbers='';
    if(labelNumbers){
      const text=(x,y,n,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="middle" font-size="${axisSize}" fill="#7a879d" pointer-events="none">${n}</text>`;
      for(let i=1;i<=b.seats;i++)if(i===1||i===b.seats||i%labelStep===0)numbers+=text((i-.5)*v.seatWidth,-axisSize*.58,i);
      for(let i=1;i<=b.rows;i++)if(i===1||i===b.rows||i%labelStep===0)numbers+=text(-axisSize*.55,(i-.5)*v.rowPitch,i,'end');
    }
    const interactive=b.observed?'class="svg-click" data-block="'+esc(b.name)+'"':'';
    const rectFill=blockMode&&active?'#627bc8':'none';
    const seatSVG=blockMode?'':(byBlock.get(b.name)||[]).map(r=>{const size=Math.min(r.w,r.h)*.86;return `<rect x="${r.x+(r.w-size)/2}" y="${r.y+(r.h-size)/2}" width="${size}" height="${size}" rx=".035" class="svg-click" data-seat="${esc(r.block+'|'+r.row+'|'+r.seat)}" fill="${colorMode?r.color:'#7088c7'}"><title>${esc(r.block)} ${r.row}列 ${r.seat}番 / ${r.count}件 / ${esc([...r.channels].map(x=>x||'未指定').join('・'))}</title></rect>`;}).join('');
    const hit=editor&&b.observed?`<rect class="block-hit" x="${b.x}" y="${b.y}" width="${b.displayW}" height="${b.displayH}" fill="transparent" stroke="${editor.selected.has(b.name)?'#355ed1':'transparent'}" stroke-width=".22"/>`:'';
    return `<g ${interactive} data-slot="${esc(b.name)}" data-observed="${b.observed?'true':'false'}" data-rotation="${b.rotation||0}"${editor?.selected.has(b.name)?' data-selected="true"':''}>
      <g transform="${blockTransform(b)}"><rect x="0" y="0" width="${b.w}" height="${b.h}" rx=".12" fill="${rectFill}" fill-opacity="${opacity}" stroke="${outline}" stroke-width=".08" stroke-dasharray="${b.observed?'.25 .18':'.18 .25'}"/>
      <text x="${labelX}" y="${labelY-(labelNumbers?axisSize*.88:0)}" text-anchor="middle" font-weight="bold" font-size="${fs}" fill="${nameColor}">${esc(b.name)}</text>
      ${numbers}
      ${blockMode&&active?`<text x="${labelX}" y="${b.h/2}" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-size="${Math.min(b.w*.26,b.h*.22,fs*1.75)}" font-weight="bold" pointer-events="none">${count}</text>`:''}</g>
      ${seatSVG}${hit}
      <title>${esc(b.name)} — ${count}席（表示条件内）${b.observed?'':'・未回答のブロック枠'}</title></g>`;
  }).join('');
  return `<svg id="seatmap" xmlns="http://www.w3.org/2000/svg" viewBox="${-padding} ${-padding} ${maxX+padding*2} ${maxY+padding*2}" role="img" aria-label="回答座席マップ" font-family="sans-serif" style="width:${state.zoom}%;min-width:${Math.round(480*state.zoom/100)}px">
  <rect x="${-padding}" y="${-padding}" width="${maxX+padding*2}" height="${maxY+padding*2}" fill="#f9fafc"/>
  <rect x="0" y="0" width="${maxX}" height="${maxY}" rx=".2" fill="#fff" stroke="#b6c2d8" stroke-width=".13"/>
  <text x="${v.width/2}" y="-1.25" text-anchor="middle" fill="#66748b" font-size="${fs*1.5}">前方 / FRONT</text>
  ${guideSVG}</svg>`;
}
function filters(){const e=current();return `<div class="filters"><label>公演日 <select id="date-filter">${opt('','全公演',state.date)}${e.dates.map(d=>opt(d,fmtDate(d),state.date)).join('')}</select></label><label>当選枠 <select id="channel-filter">${opt('*','すべて',state.channel)}${CHANNELS.map(c=>opt(c,c||'未指定',state.channel)).join('')}</select></label></div>`;}
function mapView(){
  const e=current(),v=venue(),l=layout(),rs=filtered(),rects=seatRects(rs,l,v),unique=rects,days=new Set(rs.map(r=>r.date));
  const dims=l.effective;
  return `<div class="stats"><div class="stat"><small>回答数（表示中）</small><strong>${fmt(rs.length)} <small>件</small></strong></div><div class="stat"><small>座席数（重複除外）</small><strong>${fmt(unique.length)} <small>席</small></strong></div><div class="stat"><small>回答ブロック</small><strong>${new Set(rs.map(r=>r.block)).size} <small>個</small></strong></div><div class="stat"><small>対象公演日</small><strong>${days.size} <small>/ ${e.dates.length}日</small></strong></div></div>
  <div class="map-layout"><section class="panel map-panel"><div class="panel-header"><div><h2>座席マップ</h2><p class="subtle">${esc(v.name)} · 描画範囲自動</p></div><div class="actions"> ${editor?`${button(layoutSaving?'保存中…':'配置を保存','save-layout','primary tiny',layoutSaving?'disabled':'')}${button('キャンセル','cancel-layout','tiny',layoutSaving?'disabled':'')}`:`${button('更新','reload','tiny')}${button('PNG出力','export-image','tiny')}${button('配置を編集','start-layout','primary tiny',l.blocks.length?'':'disabled')}`}</div></div>
  <div class="panel-body map-toolbar stack">${filters()}<div class="toolbar"><div class="map-modes" role="group" aria-label="表示モード">${[['seat','座席分布'],['block','ブロック分布'],['channel','当選枠']].map(([k,t])=>button(t,'display-mode',state.mode===k?'active':'',`data-mode="${k}" aria-pressed="${state.mode===k}"`)).join('')}</div><div class="filters"><label>拡大 <select id="zoom-select">${[50,75,100,150,200,300,400,600,800].map(n=>opt(String(n),n+'%',String(state.zoom))).join('')}</select></label><label class="check"><input id="guides-toggle" type="checkbox" ${state.guides?'checked':''}>番号表示</label><label class="check"><input id="missing-guides-toggle" type="checkbox" ${state.missingGuides?'checked':''}>未回答ブロック枠</label></div></div></div>
  
  ${l.expanded?'<div class="notice" style="margin:0 12px 10px">回答が設定サイズを超えたため、欠落しないように配置範囲を拡張しました。</div>':''}
  ${l.mismatch?'<div class="notice" style="margin:0 12px 10px">異なるブロック名の形式が含まれています。別の段に表示しました。公演設定と回答内容を確認してください。</div>':''}
  ${l.sparseGuides?'<div class="notice" style="margin:0 12px 10px">配置範囲が大きいため、未回答ブロック枠の表示を省略しています。回答位置は保持しています。</div>':''}
  ${editor?`<div class="edit-banner"><div><b>配置編集モード</b> <span>${editor.dirty?'未保存':'変更なし'}</span></div><p>ブロックをドラッグして移動。複数選択するとまとめて移動できます。拡大時は「スクロール操作」で表示範囲を移動できます。</p><label class="check"><input id="multi-select" type="checkbox" ${editor.multi?'checked':''} ${layoutSaving?'disabled':''}>複数選択（Ctrl / Shiftでも選択）</label><label class="check"><input id="layout-pan" type="checkbox" ${editor.pan?'checked':''} ${layoutSaving?'disabled':''}>スクロール操作（ドラッグ移動を一時停止）</label></div>`:''}
  <div class="map-area ${editor?(editor.pan?'editing panning':'editing'):''}">${svgMap(l,rects)}</div>
  <div class="legend">${state.mode==='channel'?CHANNELS.map(c=>`<span><i style="background:${COLORS[c]}"></i>${c||'未指定'}</span>`).join('')+'<span><i style="background:#45566e"></i>複数枠</span>':state.mode==='block'?'<span><i style="background:#627bc8"></i>回答あり・数字は実回答座席数</span>':'<span><i style="background:#7088c7"></i>回答あり</span>'}<span>空白＝回答なし</span>${state.missingGuides?'<span>点線＝配置枠（座席の補完なし）</span>':''}</div>
  </section><aside class="inspector">
  ${editor?editorPanel(l):`<section class="panel"><div class="panel-header"><h2>ブロック配置</h2></div><div class="panel-body stack"><div class="grid-metrics"><div><span>固定グリッド</span><b>${dims.blockRows||'—'}段 × ${dims.blockCols||'—'}ブロック</b></div><div><span>基本ブロック</span><b>${dims.seatRows}列 × ${dims.seatCols}席</b></div></div><p class="caption">全公演の回答から共通サイズを算出。未使用のアルファベットは詰め、数字の欠番は空白のまま保持します。</p>${button('基本サイズ・配置設定','edit-grid','full')}${button('現在のサイズを固定','fix-grid','tiny',!l.blocks.length||!dims.blockRows||!dims.blockCols?'disabled':'')}${(e.grid?.blockRows||e.grid?.blockCols)?button('段数・横幅を自動に戻す','auto-grid','tiny'):''}<div class="section-divider"></div><p class="caption">ブロック単位の調整（表示上の位置）</p><select id="block-select" aria-label="ブロックを選択"><option value="">ブロックを選択</option>${l.blocks.map(b=>opt(b.name,b.name,'')).join('')}</select><button data-action="edit-block" class="full">選択したブロックを編集</button>${button('自動配置に戻す','reset-blocks','ghost tiny')}</div></section>`}
  </aside></div>`;
}
function editorPanel(l){
  const bs=selectedBlocks(),disabled=layoutSaving?'disabled':'',one=bs.length?disabled:'disabled',many=bs.length>1?disabled:'disabled';
  return `<section class="panel"><div class="panel-header"><h2>配置ツール</h2><span class="tag">${bs.length}個選択</span></div><div class="panel-body stack">
  <div class="actions">${button('すべて選択','select-all','tiny',disabled)}${button('選択解除','clear-selection','tiny',one)}</div>
  <select id="layout-block-select" aria-label="ブロックを選択" ${disabled}><option value="">ブロックを選択</option>${l.blocks.map(b=>opt(b.name,b.name+(editor.selected.has(b.name)?'（選択中）':''),'')).join('')}</select>
  <div class="selected-names">${bs.length?esc(bs.map(b=>b.name).join('、')):'マップまたは上のリストから選択'}</div>
  <div class="section-divider"></div><b class="tool-heading">少し移動</b><div class="nudge-grid">${[['↑',0,-1],['←',-1,0],['↓',0,1],['→',1,0]].map(([t,dx,dy])=>button(t,'nudge-blocks','tiny',`data-dx="${dx}" data-dy="${dy}" ${one} aria-label="選択ブロックを${t}に移動"`)).join('')}</div>
  <div class="section-divider"></div><b class="tool-heading">回転</b><div class="layout-tool-grid">${[90,180,270].map(angle=>button('↻ '+angle+'°','rotate-blocks','tiny',`data-angle="${angle}" ${one}`)).join('')}</div>
  <p class="caption">各ブロックの中心を基準に回転します（端では位置を調整）。</p>
  <div class="section-divider"></div><b class="tool-heading">整列・等間隔</b><div class="grid2">${button('横一列','align-blocks','tiny',`data-kind="horizontal" ${many}`)}${button('縦一列','align-blocks','tiny',`data-kind="vertical" ${many}`)}${button('左揃え','align-blocks','tiny',`data-kind="left" ${many}`)}${button('上揃え','align-blocks','tiny',`data-kind="top" ${many}`)}</div>
  <p class="caption">横・縦一列は現在の並び順を維持し、一定の間隔で並べ直します。</p>
  ${bs.length===1?button('選択ブロックの詳細調整','edit-selected','full',disabled):''}
  <div class="section-divider"></div>${button('自動配置に戻す','reset-placement','ghost tiny',disabled)}
  <p class="caption">元の位置・向きに戻します。列数・番号数の個別設定は残ります。</p>
  </div></section>`;
}
function responsesView(){
  const term=state.search.toLowerCase();const rs=filtered().filter(r=>!term||[r.date,r.block,r.row,r.seat,r.channel].join(' ').toLowerCase().includes(term)).sort((a,b)=>b.date.localeCompare(a.date)||compareBlocks(a.block,b.block)||a.row-b.row||a.seat-b.seat);
  const pages=Math.max(1,Math.ceil(rs.length/30));state.page=Math.min(pages,state.page);const list=rs.slice((state.page-1)*30,state.page*30);
  return `<section class="panel"><div class="panel-header"><div><h2>回答一覧</h2><p class="subtle">${fmt(rs.length)}件</p></div><div class="actions">${button('CSV取込','import')}${button('CSV出力','export-csv')}${button('＋ 手動登録','add-response','primary')}</div></div><div class="panel-body toolbar">${filters()}<input id="response-search" value="${esc(state.search)}" placeholder="ブロック・列・番号を検索" aria-label="回答検索" style="max-width:240px"><input id="file-input" type="file" accept=".csv,text/csv" hidden></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>参加日</th><th>ブロック</th><th>列</th><th>番号</th><th>当選枠</th><th>操作</th></tr></thead><tbody>${list.map(r=>`<tr><td>${fmtDate(r.date)}</td><td><b>${esc(r.block)}</b></td><td>${r.row}</td><td>${r.seat}</td><td><span class="tag" style="color:${COLORS[r.channel]}">${esc(r.channel||'未指定')}</span></td><td>${button('編集','edit-response','tiny',`data-id="${esc(r.id)}"`)} ${button('削除','delete-response','tiny danger',`data-id="${esc(r.id)}"`)}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">回答がありません</td></tr>'}</tbody></table></div>
  <div class="pager">${button('前へ','prev-page','tiny',state.page===1?'disabled':'')}<span>${state.page} / ${pages}</span>${button('次へ','next-page','tiny',state.page===pages?'disabled':'')}</div></section>`;
}
function settingsView(){const e=current(),v=venue();return `<div class="settings stack"><section class="panel"><div class="panel-header"><h2>公演情報</h2>${button('編集','edit-event')}</div><div class="panel-body stack"><div class="grid2"><div><p class="subtle">アーティスト</p><b>${esc(e.artist)}</b></div><div><p class="subtle">コンサート</p><b>${esc(e.title)}</b></div><div><p class="subtle">会場</p><b>${esc(v?.name)}</b></div><div><p class="subtle">公演日</p><b>${e.dates.map(fmtDate).join(' / ')}</b></div></div></div></section><section class="panel"><div class="panel-header"><h2>回答フォーム</h2><span class="tag ${e.formOpen?'open':''}">${e.formOpen?'受付中':'停止中'}</span></div><div class="panel-body stack"><p>URLを共有すると、ログインなしで座席情報を回答できます。回答一覧・座席マップは管理者限定です。</p><input readonly id="form-url" value="${esc(formURL())}" aria-label="回答URL"><div class="actions">${button('URLをコピー','copy-link','primary')}${button('フォームを開く','open-form')}${button(e.formOpen?'回答受付を停止':'回答受付を開始','toggle-open',e.formOpen?'danger':'')}</div><p class="caption">受付開始前に公開設定とApp Checkを確認してください。無料プランの上限を超えるとサービスが制限される可能性があります。ローカルプレビューではURLを別端末に共有できません。</p></div></section><section class="panel danger-zone"><div class="panel-header"><h2>公演の削除</h2></div><div class="panel-body stack"><p class="caption">この公演の回答・座席配置・回答フォームを完全に削除します。会場と他の公演は残ります。</p><div class="actions">${button('この公演を削除','delete-event','danger')}</div></div></section></div>`;}
function venuesView(){return `<div class="section-head"><div><h2>会場管理</h2><p>会場名のみで登録できます。座席の描画範囲は各公演の回答から自動算出します。</p></div>${button('＋ 会場を登録','new-venue','primary')}</div><div class="venue-grid">${state.venues.map(v=>`<div class="venue-card"><h3>${esc(v.name)}</h3><div class="venue-metrics"><div>登録公演<b>${state.events.filter(e=>e.venueId===v.id).length}件</b></div><div>描画範囲<b>自動</b></div></div>${button('会場名を編集','edit-venue','',`data-id="${esc(v.id)}"`)}</div>`).join('')||'<div class="panel empty">会場を登録してください</div>'}</div>`;}
function render(){
  const area=$('.map-area'),scroll=area?{left:area.scrollLeft,top:area.scrollTop}:null;
  const e=current(),v=venue();
  app.innerHTML=`<div class="shell"><aside class="sidebar">${brand()}<div class="side-title">コンサート ${button('＋','new-event','tiny','aria-label="公演を登録"')}</div>${concertPicker()}${button('会場管理','venues','navlink '+(state.tab==='venues'?'active':''))}<div class="sidebar-foot"><div class="statusline"><span class="statusdot ${state.store.demo?'demo':''}"></span>${state.store.demo?'ローカルプレビュー':'Firebase 接続済み'}</div><span>管理者 · v0.1.7</span>${state.store.demo?'':button('ログアウト','logout','tiny')}</div></aside>
  <main class="main"><div class="topline"><div><p class="breadcrumb">${state.tab==='venues'?'設定 / 会場':'コンサート / 管理画面'}</p><h1>${state.tab==='venues'?'会場管理':esc(e?.title||'コンサート管理')}</h1>${e&&state.tab!=='venues'?`<p class="date-caption">${esc(e.artist)} · ${esc(v?.name||'未設定')} · ${e.dates.length}公演</p>`:''}</div><div class="actions">${e&&!e.deletionPending&&state.tab!=='venues'?`${button(e.formOpen?'受付中':'受付停止中','toggle-open',e.formOpen?'':'ghost')}${button('回答URL','copy-link','primary')}`:''}</div></div>
  ${state.store.demo?'<div class="notice">ローカルプレビューです。サンプル座席データは架空で、Firebase未接続です。実際の回答の共有はできません。</div>':''}
  ${state.tab==='venues'?venuesView():e?.deletionPending?pendingDeletionView(e):e&&v?`<nav class="tabs">${[['map','座席マップ'],['responses','回答一覧'],['settings','公演設定']].map(([k,t])=>button(t,'tab',state.tab===k?'active':'',`data-tab="${k}"`)).join('')}</nav>${state.tab==='responses'?responsesView():state.tab==='settings'?settingsView():mapView()}`:e?`<section class="panel empty"><h2>会場が設定されていません</h2><p>公演情報の会場を設定してください。</p><div class="actions" style="justify-content:center;margin-top:16px">${button('公演情報を編集','edit-event')}${button('この公演を削除','delete-event','danger')}</div></section>`:`<section class="panel empty"><h2>公演を登録しましょう</h2><p>会場と公演日を登録すると座席マップを作成できます。</p><div class="actions" style="justify-content:center;margin-top:16px">${button('会場を登録','new-venue')}${button('公演を登録','new-event','primary')}</div></section>`}
  </main></div>`;
  const newArea=$('.map-area');if(scroll&&newArea){newArea.scrollLeft=scroll.left;newArea.scrollTop=scroll.top;}
  setupMapClicks();
}
function formURL(){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('form',state.eventId);return url.toString();}
function editVenue(v=null){
  const x=v||{name:''};
  openModal(v?'会場名を編集':'会場を登録',`${field('会場名','name',x.name,'text','required maxlength="100" placeholder="例：Kアリーナ横浜"')}<p class="caption">正確な寸法・座席幅・ブロック間隔の入力は不要です。描画は公演ごとの回答情報とブロック設定を基に自動調整されます。</p>`,async fd=>{
    const normalized=normalizeVenue(Object.fromEntries(fd));await state.store.putVenue({...x,...normalized,id:x.id||uid()});await refresh();toast('会場を保存しました');
  });
}
function editEvent(e=null){
  if(!state.venues.length){toast('先に会場を登録してください');editVenue();return;}
  const x=e||{artist:'',title:'',venueId:state.venues[0].id,dates:[],formOpen:false,overrides:{}};
  openModal(e?'公演情報を編集':'公演を登録',`${field('アーティスト','artist',x.artist,'text','required maxlength="100"')}${field('コンサート名','title',x.title,'text','required maxlength="100"')}${selectField('会場','venueId',state.venues.map(v=>opt(v.id,v.name,x.venueId)).join(''))}<label class="field"><span>公演日（1行に1日・YYYY-MM-DD）</span><textarea name="dates" rows="4" placeholder="2027-01-09&#10;2027-01-10" required>${esc(x.dates.join('\n'))}</textarea></label><label class="check"><input name="formOpen" type="checkbox" ${x.formOpen?'checked':''}>回答受付を開始する</label>`,async fd=>{
    const artist=String(fd.get('artist')).trim(),title=String(fd.get('title')).trim(),dates=[...new Set(String(fd.get('dates')).split(/[\s,、]+/).filter(Boolean))].sort();
    if(!artist||!title||!dates.length||dates.length>60||dates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||isNaN(Date.parse(d))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d))throw Error('公演情報と日付を正しく入力してください（最大60日）');
    if(e&&state.responses.some(r=>!dates.includes(r.date)))throw Error('回答済みの公演日は削除できません');
    const id=x.id||uid();await state.store.putEvent({...x,id,artist,title,venueId:String(fd.get('venueId')),dates,formOpen:fd.has('formOpen')});state.tab='map';state.eventSearch='';state.date='';state.channel='*';await refresh(id);toast('公演を保存しました');
  });
}
function responseFields(dates,r={}){return `${selectField('参加日 <span class="req">必須</span>','date',dates.map(d=>opt(d,fmtDate(d),r.date||dates[0])).join(''))}${field('ブロック <span class="req">必須</span>','block',r.block||'','text','required maxlength="10" placeholder="例：A または A1" autocapitalize="characters"')}<div class="grid2">${field('列 <span class="req">必須</span>','row',r.row||'','number','min="1" max="200" required placeholder="例：5"')}${field('番号 <span class="req">必須</span>','seat',r.seat||'','number','min="1" max="300" required placeholder="例：12"')}</div>${selectField('当選枠（任意）','channel',CHANNELS.map(c=>opt(c,c||'選択しない',r.channel||'')).join(''))}`;}
function editResponse(r=null){
  const e=current();openModal(r?'回答を編集':'回答を登録',responseFields(e.dates,r||{}),async fd=>{const norm=normalizeResponse(Object.fromEntries(fd),e.dates);await state.store.putResponses(e.id,[{...norm,id:r?.id||uid(),createdAt:Date.now()}]);await loadResponses();toast('回答を保存しました');});
}
function editGrid(){
  const e=current(),g=e.grid||{},l=layout(),d=l.effective;
  const autoField=(title,key,actual,max)=>field(title,key,g[key]??'','number',`min="1" max="${max}" step="1" placeholder="自動：${actual||'未設定'}"`);
  openModal('基本サイズ・配置設定',`<p class="caption">入力しない項目は全公演の回答から自動算出します。固定値以上の回答があれば、回答を欠落させないために範囲を拡張します。</p>${selectField('ブロック名の形式','mode',[['auto','自動判定'],['numbered','A1・A2・B1…'],['letters','A・B・C…']].map(([k,t])=>opt(k,t,g.mode||'auto')).join(''))}<div class="grid2">${autoField('縦ブロック段数','blockRows',d.blockRows,18278)}${autoField('横ブロック数','blockCols',d.blockCols,999)}${autoField('基本列数','seatRows',d.seatRows,200)}${autoField('基本番号数','seatCols',d.seatCols,300)}</div>${field('左余白（表示単位）','leftMargin',g.leftMargin??0,'number','min="0" max="300" step="0.1"')}<p class="caption">回答のあるアルファベットだけを昇順に配置します。A1・A2形式は数字の欠番を保持し、A・B形式は横ブロック数で折り返します。固定した段数・横幅は描画上の余白として維持されます。手動位置の調整は保持されます。</p>`,async fd=>{await saveEvent({...e,grid:normalizeGrid(Object.fromEntries(fd))});toast('ブロック配置を保存しました');});
}
function editBlock(name){
  const b=layout().blocks.find(x=>x.name===name);if(!b){toast('ブロックを選択してください');return;}
  openModal(name+' ブロック調整',`<p class="caption">現在の回答最大値：${b.observedRows}列・${b.observedSeats}番。未回答の座席自体は描画されません。</p><div class="grid2">${field('列数','rows',b.rows,'number',`required min="${Math.max(1,b.observedRows)}" max="200"`)}${field('番号数','seats',b.seats,'number',`required min="${Math.max(1,b.observedSeats)}" max="300"`)}${field('左位置（表示単位）','x',b.x.toFixed(2),'number','min="0" step="0.01" required')}${field('前位置（表示単位）','y',b.y.toFixed(2),'number','min="0" step="0.01" required')}</div>${selectField('回転（時計回り）','rotation',[0,90,180,270].map(n=>opt(String(n),n+'°',String(b.rotation))).join(''))}`,async fd=>{const e=current();const o=Object.fromEntries([...fd].map(([k,v])=>[k,Number(v)]));if(!Number.isFinite(o.x)||!Number.isFinite(o.y)||o.x<0||o.y<0)throw Error('位置は0以上の数値で入力してください');const old=editor?.overrides||e.overrides||{},next={...old,[b.name]:{...old[b.name],...o}};if(editor){updateDraft(next);toast('仮配置を更新しました');}else{await state.store.putLayout(e.id,next);state.events=state.events.map(x=>x.id===e.id?{...x,overrides:next}:x);render();toast('ブロックを調整しました');}});
}
async function importCSV(file){
  if(!file)return;
  if(file.size>5*1024*1024)throw Error('5MB以下のCSVを選択してください');
  const e=current(),rows=parseCSV(await file.text());if(rows.length>5000)throw Error('一度に取り込めるのは5,000件までです');
  const existing=new Set(state.responses.map(responseKey)),valid=[],invalid=[];let duplicates=0;
  for(const r of rows){try{const n=normalizeResponse(r.data,e.dates),k=responseKey(n);if(existing.has(k)){duplicates++;continue;}existing.add(k);valid.push({...n,id:uid(),createdAt:Date.now()});}catch(err){invalid.push(r.line+'行目：'+err.message);}}
  openModal('CSV取り込み確認',`<div class="grid3"><div>登録 <b>${valid.length}</b>件</div><div>重複 <b>${duplicates}</b>件</div><div>不正 <b>${invalid.length}</b>件</div></div><p class="caption">同一公演日・ブロック・列・番号の重複はスキップします。既存の回答は上書きしません。</p>${invalid.length?`<div class="notice">${invalid.slice(0,10).map(esc).join('<br>')}${invalid.length>10?'…':''}</div>`:''}`,async()=>{if(valid.length)await state.store.putResponses(e.id,valid);if(current()?.id===e.id)await loadResponses();toast(valid.length+'件を登録しました');},'取り込む');
}
function exportImage(){
  const svg=$('#seatmap');if(!svg)return;const vb=svg.viewBox.baseVal,v=venue(),copy=svg.cloneNode(true);
  const target=Math.max(2200,Math.ceil(vb.width/Math.min(v.seatWidth,v.rowPitch)*22)),ratio=vb.height/vb.width;
  const width=Math.max(1,Math.floor(Math.min(target,8192,8192/ratio,Math.sqrt(24000000/ratio)))),height=Math.max(1,Math.round(width*ratio));
  copy.removeAttribute('style');copy.setAttribute('width',width);copy.setAttribute('height',height);
  const blob=new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),img=new Image();
  img.onload=()=>{const c=document.createElement('canvas');c.width=width;c.height=height;c.getContext('2d').drawImage(img,0,0,width,height);c.toBlob(b=>{if(b)download('StageMaker-map.png',b);else toast('画像を生成できませんでした');});URL.revokeObjectURL(url);};img.onerror=()=>{URL.revokeObjectURL(url);toast('画像を生成できませんでした');};img.src=url;
}
function setupMapClicks(){
  const svg=$('#seatmap');if(!svg)return;
  if(!editor){
    svg.addEventListener('click',e=>{
      const rect=e.target.closest('[data-seat]');if(rect){const [b,r,s]=rect.dataset.seat.split('|');toast(b+'・'+r+'列 '+s+'番');return;}
      const block=e.target.closest('[data-block]');if(block)editBlock(block.dataset.block);
    });return;
  }
  let drag=null;
  const point=e=>{const matrix=svg.getScreenCTM();if(!matrix)return null;const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(matrix.inverse());};
  svg.addEventListener('pointerdown',e=>{
    if(layoutSaving||editor.pan||drag||e.button!==0||!e.isPrimary)return;
    const el=e.target.closest('[data-block]');if(!el)return;
    const name=el.dataset.block,p=point(e);if(!p)return;
    const toggle=editor.multi||e.shiftKey||e.ctrlKey||e.metaKey,wasSelected=editor.selected.has(name);
    const names=wasSelected?[...editor.selected]:toggle?[...editor.selected,name]:[name];
    const blocks=layout().blocks.filter(b=>names.includes(b.name));
    const elements=[...svg.querySelectorAll('[data-block]')].filter(g=>names.includes(g.dataset.block));
    drag={id:e.pointerId,name,toggle,wasSelected,names,blocks,elements,p,clientX:e.clientX,clientY:e.clientY,moved:false,dx:0,dy:0};
    svg.setPointerCapture(e.pointerId);e.preventDefault();
  });
  svg.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moved&&Math.hypot(e.clientX-drag.clientX,e.clientY-drag.clientY)<4)return;
    const p=point(e);if(!p)return;
    drag.moved=true;Object.assign(drag,clampMove(drag.blocks,p.x-drag.p.x,p.y-drag.p.y));
    for(const el of drag.elements)el.setAttribute('transform',`translate(${drag.dx} ${drag.dy})`);
  });
  const finish=(e,cancel=false)=>{
    if(!drag||drag.id!==e.pointerId)return;
    const d=drag;drag=null;
    if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);
    if(cancel){for(const el of d.elements)el.removeAttribute('transform');return;}
    if(d.moved){editor.selected=new Set(d.names);updateDraft(moveBlocks(editor.overrides,d.blocks,d.dx,d.dy));}
    else selectBlock(d.name,d.toggle);
  };
  svg.addEventListener('pointerup',e=>finish(e));
  svg.addEventListener('pointercancel',e=>finish(e,true));
  svg.addEventListener('lostpointercapture',e=>finish(e,true));
}
async function doAction(action,el){
  const e=current();
  if(layoutSaving||state.busy)return;
  if(editor&&['event','tab','venues','new-venue','new-event','logout','toggle-open','copy-link','reload','delete-event'].includes(action)){
    if(action==='tab'&&el.dataset.tab==='map')return;
    if(!discardLayout()){render();return;}render();
  }
  switch(action){
    case'start-layout':beginLayout();break;
    case'save-layout':await commitLayout();break;
    case'cancel-layout':if(discardLayout()){render();toast('配置編集を終了しました');}break;
    case'select-all':if(editor){editor.selected=new Set(layout().blocks.map(b=>b.name));render();}break;
    case'clear-selection':if(editor){editor.selected.clear();render();}break;
    case'nudge-blocks':if(editor)updateDraft(moveBlocks(editor.overrides,selectedBlocks(),Number(el.dataset.dx)*venue().seatWidth,Number(el.dataset.dy)*venue().rowPitch));break;
    case'rotate-blocks':if(editor)updateDraft(rotateBlocks(editor.overrides,selectedBlocks(),Number(el.dataset.angle)));break;
    case'align-blocks':if(editor){const k=el.dataset.kind;updateDraft(alignBlocks(editor.overrides,selectedBlocks(),k,k==='vertical'?venue().rowGap:venue().gap));}break;
    case'edit-selected':if(editor&&editor.selected.size===1)editBlock([...editor.selected][0]);break;
    case'reset-placement':if(editor&&confirm('位置と回転を自動配置に戻しますか？'))updateDraft(resetPlacement(editor.overrides));break;
    case'close':modal.close();break;
    case'event':await changeEvent(el.dataset.id);break;
    case'tab':state.tab=el.dataset.tab;state.page=1;render();break;
    case'venues':state.tab='venues';render();break;
    case'new-venue':editVenue();break;
    case'edit-venue':editVenue(state.venues.find(v=>v.id===el.dataset.id));break;
    case'new-event':editEvent();break;
    case'edit-event':editEvent(e);break;
    case'delete-event':await removeEvent(e);break;
    case'reload':await loadResponses();toast('回答を更新しました');break;
    case'add-response':editResponse();break;
    case'edit-response':editResponse(state.responses.find(r=>r.id===el.dataset.id));break;
    case'delete-response':if(confirm('この回答を削除しますか？')){await state.store.deleteResponse(e.id,el.dataset.id);await loadResponses();toast('回答を削除しました');}break;
    case'import':$('#file-input').click();break;
    case'export-csv':download('StageMaker-responses.csv',new Blob([toCSV(filtered())],{type:'text/csv;charset=utf-8'}));break;
    case'export-image':exportImage();break;
    case'prev-page':state.page--;render();break;
    case'next-page':state.page++;render();break;
    case'toggle-open':if(confirm(e.formOpen?'回答受付を停止しますか？':'回答受付を開始しますか？')){await saveEvent({...e,formOpen:!e.formOpen});toast(e.formOpen?'受付を停止しました':'受付を開始しました');}break;
    case'copy-link':openModal('回答フォームURL',`<input id="share-link" value="${esc(formURL())}" readonly><p class="caption">${e.formOpen?'受付中':'現在は受付停止中です。'}${state.store.demo?' ローカルプレビューは別端末へ共有できません。':''}</p>`,async()=>{if(navigator.clipboard){try{await navigator.clipboard.writeText(formURL());toast('URLをコピーしました');return;}catch{}}const i=$('#share-link');i.select();toast('選択したURLをコピーしてください');return false;},'コピー');break;
    case'open-form':window.open(formURL(),'_blank','noopener');break;
    case'display-mode':if(['seat','block','channel'].includes(el.dataset.mode)){state.mode=el.dataset.mode;render();}break;
    case'edit-grid':editGrid();break;
    case'auto-grid':{const {blockRows,blockCols,...rest}=e.grid||{};await saveEvent({...e,grid:normalizeGrid(rest)});toast('段数・横幅を自動に戻しました');break;}
    case'fix-grid':{const fixed=layout().effective;await saveEvent({...e,grid:normalizeGrid(fixed)});toast('現在の範囲・基本サイズを固定しました');break;}
    case'edit-block':editBlock($('#block-select').value);break;
    case'reset-blocks':if(confirm('すべてのブロック調整（サイズ・位置・回転）を解除しますか？')){await state.store.putLayout(e.id,{});state.events=state.events.map(x=>x.id===e.id?{...x,overrides:{}}:x);render();}break;
    case'login':{el.disabled=true;el.textContent='Google認証中…';try{await state.store.signIn();}catch(err){console.error(err);login(null,false,err);}finally{if(el.isConnected){el.disabled=false;el.textContent='Googleでログイン';}}break;}
    case'restart':location.reload();break;
    case'logout':await state.store.signOut();break;
  }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)doAction(el.dataset.action,el).catch(fail);});
document.addEventListener('change',e=>{const id=e.target.id;if(layoutSaving||state.busy)return;if(id==='event-select'&&e.target.value){doAction('event',{dataset:{id:e.target.value}}).catch(fail);return;}if(id==='layout-pan'&&editor){editor.pan=e.target.checked;render();}if(id==='multi-select'&&editor){editor.multi=e.target.checked;render();}if(id==='layout-block-select'&&editor&&e.target.value){selectBlock(e.target.value,editor.multi);}if(id==='date-filter'){state.date=e.target.value;state.page=1;render();}if(id==='channel-filter'){state.channel=e.target.value;state.page=1;render();}if(id==='guides-toggle'){state.guides=e.target.checked;render();}if(id==='missing-guides-toggle'){state.missingGuides=e.target.checked;render();}if(id==='zoom-select'){state.zoom=Number(e.target.value);render();}if(id==='file-input'){importCSV(e.target.files[0]).catch(fail);e.target.value='';}});
document.addEventListener('input',e=>{if(e.target.id==='event-search'){updateEventSearch(e.target.value);return;}if(e.target.id==='response-search'){state.search=e.target.value;state.page=1;const pos=e.target.selectionStart;render();const i=$('#response-search');i.focus();i.setSelectionRange(pos,pos);}});
function login(user,allowed,error=null){
  app.innerHTML=`<div class="login"><section class="panel">${brand()}<h1>管理者ログイン</h1><p>${user&&!allowed?'このアカウントには管理者権限がありません。FirebaseのadminsコレクションにUIDを登録し、メール確認済みのGoogleアカウントでログインしてください。':'Googleアカウントでログインしてください。'}</p>${error?`<div class="connection-detail" role="alert"><b>${esc(error.code||'ログインエラー')}</b><br>${esc(errorHint(error))}<br>${esc(error.message||'')}</div>`:''}${user?`<p>UID: ${esc(user.uid)}</p><div class="stack">${button('権限を再確認','restart','primary')}${button('ログアウト','logout')}</div>`:`<div class="stack">${button('Googleでログイン','login','primary')}</div>`}</section></div>`;
}
async function publicForm(id){
  showLoading('回答フォームを読み込んでいます','公演情報と受付状況を確認しています。');
  let form;try{form=await state.store.getForm(id);}catch(e){showFailure(e,null,'回答フォームに接続できませんでした');return;}
  const header=`<div class="form-page">${brand()}`;
  if(!form?.open){app.innerHTML=header+'<section class="panel empty"><h2>回答受付は終了しました</h2><p>URLまたは受付状況をご確認ください。</p></section></div>';return;}
  app.innerHTML=header+`<section class="panel"><p class="subtle">${esc(form.artist)}</p><h1>${esc(form.title)}</h1><p class="subtle">${esc(form.venue)}</p><h2 style="margin-top:19px">座席情報の回答</h2><p class="subtle">お手元のチケットを確認し、座席情報を入力してください。名前や連絡先の入力は不要です。</p>${state.store.demo?'<div class="notice" style="margin-top:12px">ローカルデモ：この端末のみに保存されます。</div>':''}<form id="public-form" class="stack">${responseFields(form.dates)}<p class="caption">回答は管理者のみが閲覧します。</p><button type="submit" class="primary">回答を送信する</button></form></section></div>`;
  $('#public-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type=submit]');b.disabled=true;b.textContent='送信中…';try{const r=normalizeResponse(Object.fromEntries(new FormData(f)),form.dates);await state.store.submit(id,r);app.innerHTML=header+'<section class="panel empty"><h2>回答を受け付けました</h2><p>ご協力ありがとうございます。</p><button id="answer-again" class="primary" style="margin-top:18px">別の座席を回答する</button></section></div>';$('#answer-again').onclick=()=>publicForm(id);}catch(err){fail(err);b.disabled=false;b.textContent='回答を送信する';}};
}
async function startup(){
  try{
    showLoading('StageMaker を起動しています','接続設定を読み込んでいます。');
    state.store=await createStore({onPhase:showLoading});
    const form=new URL(location.href).searchParams.get('form');
    if(form!==null){if(!/^[a-zA-Z0-9-]{1,64}$/.test(form)){app.innerHTML='<main class="loading">無効なURLです。</main>';return;}await publicForm(form);return;}
    const resetSession=()=>{editor=null;layoutSaving=false;state.busy=false;state.eventSearch='';state.authEpoch++;responseLoad++;state.events=[];state.venues=[];state.responses=[];state.eventId='';};
    state.store.authState(async(user,allowed)=>{
      resetSession();state.user=user;
      if(!allowed){login(user,allowed);return;}
      const epoch=state.authEpoch;
      if(!state.store.demo)showLoading('公演情報を読み込んでいます','会場設定・公演設定・座席データを取得しています。');
      try{await refresh('',epoch);}catch(err){if(epoch===state.authEpoch)showFailure(err,user,'公演データを読み込めませんでした');}
    },{onPhase:showLoading,onError:(err,user)=>{resetSession();state.user=user;showFailure(err,user);}});
  }catch(err){showFailure(err,null,'初期化に失敗しました');}
}
if(typeof window!=='undefined')window.addEventListener('beforeunload',e=>{if(editor?.dirty||state.busy){e.preventDefault();e.returnValue='';}});
startup();
