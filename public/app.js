import {CHANNELS,COLORS,uid,normalizeResponse,normalizeVenue,blockName,layoutBlocks,seatRects,mergeSeats,responseKey,parseCSV,toCSV,predictEmptyAreas,compareBlocks,num,normalizeGrid} from './core.js?v=0.1.3';
import {createStore} from './store.js?v=0.1.3';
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
const state={store:null,user:null,events:[],venues:[],eventId:'',responses:[],tab:'map',date:'',channel:'*',mode:'seat',guides:true,zoom:100,authEpoch:0,page:1,search:'',selectedShape:'',candidate:[],busy:false};
let toastId=0;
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
function venue(){return state.venues.find(v=>v.id===current()?.venueId);}
function filtered(){return state.responses.filter(r=>(!state.date||r.date===state.date)&&(state.channel==='*'||r.channel===state.channel));}
function download(name,blob){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function openModal(title,content,handler,submit='保存'){body.innerHTML=`<h2>${esc(title)}</h2><form id="modal-form" class="stack">${content}<div class="dialog-actions">${button('キャンセル','close')}<button type="submit" class="primary">${submit}</button></div></form>`;if(!modal.open)modal.showModal();$('#modal-form').onsubmit=async(e)=>{e.preventDefault();const form=e.currentTarget;const submitBtn=form.querySelector('[type=submit]');submitBtn.disabled=true;try{if(await handler(new FormData(form),form)!==false)modal.close();}catch(err){fail(err);}finally{submitBtn.disabled=false;}};}
async function refresh(preferred=state.eventId,epoch=state.authEpoch){const [vs,es]=await Promise.all([state.store.listVenues(),state.store.listEvents()]);if(epoch!==state.authEpoch)return;state.venues=vs.sort((a,b)=>a.name.localeCompare(b.name,'ja'));state.events=es.sort((a,b)=>(b.dates?.[0]||'').localeCompare(a.dates?.[0]||''));state.eventId=state.events.some(e=>e.id===preferred)?preferred:state.events[0]?.id||'';await loadResponses();}
let responseLoad=0;
async function loadResponses(){const ticket=++responseLoad,id=state.eventId,epoch=state.authEpoch;const rows=id?await state.store.listResponses(id):[];if(ticket!==responseLoad||id!==state.eventId||epoch!==state.authEpoch)return;state.responses=rows;state.candidate=[];if(!current()?.dates.includes(state.date))state.date='';try{render();}catch(err){throw new Error('座席画面の描画エラー: '+err.message,{cause:err});}}
async function saveEvent(e){await state.store.putEvent(e);state.events=state.events.map(x=>x.id===e.id?e:x);state.candidate=[];render();}
async function changeEvent(id){state.eventId=id;state.tab='map';state.date='';state.channel='*';state.search='';state.page=1;state.selectedShape='';state.mode='seat';state.zoom=100;await loadResponses();}
function layout(){return layoutBlocks(state.responses,venue(),current().overrides||{},current().grid||{});}
function svgMap(l=layout(),rects=seatRects(filtered(),l,venue())){
  const v=venue(),event=current(),stageMode=state.mode==='stage',blockMode=state.mode==='block',colorMode=state.mode==='channel';
  const shapes=stageMode?[...(event.shapes||[]),...state.candidate]:[];
  const shapeExtents=shapes.map(s=>{const a=(s.rotation||0)*Math.PI/180,c=Math.abs(Math.cos(a)),t=Math.abs(Math.sin(a));return {x:s.x+s.w/2+(s.w*c+s.h*t)/2,y:s.y+s.h/2+(s.w*t+s.h*c)/2};});
  const maxX=Math.max(v.width,l.width,l.blocks.reduce((n,b)=>Math.max(n,b.x+b.w),0),...shapeExtents.map(s=>s.x));
  const maxY=Math.max(v.depth,l.height,l.blocks.reduce((n,b)=>Math.max(n,b.y+b.h),0),...shapeExtents.map(s=>s.y));
  const padding=Math.max(2,v.gap*.5,v.rowGap*.5),fs=Math.min(.85,Math.max(.45,v.seatWidth*.95));
  const axisSize=Math.min(v.seatWidth*.42,v.rowPitch*.35,.55);
  const counts=new Map();for(const r of rects)counts.set(r.block,(counts.get(r.block)||0)+1);
  const maxCount=Math.max(1,...counts.values());
  const actualGuides=l.slots.filter(b=>b.observed);
  // Limit the total number of text labels for unusually large grids, but keep every
  // seat coordinate intact. Normal 15 x 12 blocks have every axis label.
  const axisCount=actualGuides.reduce((n,b)=>n+b.rows+b.seats,0);
  const labelStep=Math.max(1,Math.ceil(axisCount/18000));
  const guideSVG=l.slots.map(b=>{
    const count=counts.get(b.name)||0,active=count>0,opacity=(blockMode&&active)?(.32+.53*count/maxCount):0;
    const labelX=b.x+b.w/2,labelY=b.y-Math.max(.24,axisSize*.85);
    const outline=b.observed?'#c9d4e5':'#e4e8ef';
    const nameColor=active?'#405b90':b.observed?'#718099':'#aab3c1';
    const labelNumbers=state.guides&&b.observed&&!blockMode;
    let numbers='';
    if(labelNumbers){
      const text=(x,y,n,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="middle" font-size="${axisSize}" fill="#7a879d" pointer-events="none">${n}</text>`;
      for(let i=1;i<=b.seats;i++)if(i===1||i===b.seats||i%labelStep===0)numbers+=text(b.x+(i-.5)*v.seatWidth,b.y-axisSize*.58,i);
      for(let i=1;i<=b.rows;i++)if(i===1||i===b.rows||i%labelStep===0)numbers+=text(b.x-axisSize*.55,b.y+(i-.5)*v.rowPitch,i,'end');
    }
    const interactive=b.observed?'class="svg-click" data-block="'+esc(b.name)+'"':'';
    const rectFill=blockMode&&active?'#627bc8':'none';
    return `<g ${interactive} data-slot="${esc(b.name)}" data-observed="${b.observed?'true':'false'}">
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx=".12" fill="${rectFill}" fill-opacity="${opacity}" stroke="${outline}" stroke-width=".08" stroke-dasharray="${b.observed?'.25 .18':'.18 .25'}"/>
      <text x="${labelX}" y="${labelY-(labelNumbers?axisSize*.88:0)}" text-anchor="middle" font-weight="bold" font-size="${fs}" fill="${nameColor}">${esc(b.name)}</text>
      ${numbers}
      ${blockMode&&active?`<text x="${labelX}" y="${b.y+b.h/2}" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-size="${Math.min(b.w*.26,b.h*.22,fs*1.75)}" font-weight="bold" pointer-events="none">${count}</text>`:''}
      <title>${esc(b.name)} — ${count}席（表示条件内）${b.observed?'':'・未回答のブロック枠'}</title></g>`;
  }).join('');
  const seatSVG=blockMode?'':rects.map(r=>{const size=Math.min(r.w,r.h)*.86;return `<rect x="${r.x+(r.w-size)/2}" y="${r.y+(r.h-size)/2}" width="${size}" height="${size}" rx=".035" class="svg-click" data-seat="${esc(r.block+'|'+r.row+'|'+r.seat)}" fill="${colorMode?r.color:'#7088c7'}"><title>${esc(r.block)} ${r.row}列 ${r.seat}番 / ${r.count}件 / ${esc([...r.channels].map(x=>x||'未指定').join('・'))}</title></rect>`;}).join('');
  const shapeSVG=shapes.map(s=>{const candidate=s.type==='candidate',selected=s.id===state.selectedShape;return `<g ${candidate?'':'class="svg-click" data-shape="'+esc(s.id)+'"'} transform="rotate(${s.rotation||0} ${s.x+s.w/2} ${s.y+s.h/2})"><rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx=".4" fill="${candidate?'#d4ad6d':s.type==='runway'?'#8392b0':'#6e7c99'}" fill-opacity="${candidate ? .25 : .85}" stroke="${selected?'#405aa8':candidate?'#bb8233':'#52617e'}" stroke-width="${selected ? .3 : .12}" ${candidate?'stroke-dasharray=".5 .4"':''}/><text x="${s.x+s.w/2}" y="${s.y+s.h/2}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.min(fs,s.h*.4,s.w/Math.max(5,s.label.length)*1.5)}" fill="${candidate?'#855d27':'#fff'}" pointer-events="none">${esc(s.label)}</text></g>`;}).join('');
  return `<svg id="seatmap" xmlns="http://www.w3.org/2000/svg" viewBox="${-padding} ${-padding} ${maxX+padding*2} ${maxY+padding*2}" role="img" aria-label="回答座席マップ" font-family="sans-serif" style="width:${state.zoom}%;min-width:${Math.round(480*state.zoom/100)}px">
  <rect x="${-padding}" y="${-padding}" width="${maxX+padding*2}" height="${maxY+padding*2}" fill="#f9fafc"/>
  <rect x="0" y="0" width="${v.width}" height="${v.depth}" rx=".2" fill="#fff" stroke="#b6c2d8" stroke-width=".13"/>
  <text x="${v.width/2}" y="-1.25" text-anchor="middle" fill="#66748b" font-size="${fs*1.5}">メインステージ側 / FRONT</text>
  <text x="${v.width/2}" y="${v.depth+1.25}" font-size="${fs*1.1}" text-anchor="middle" fill="#8793a8">${v.width}m × ${v.depth}m</text>
  ${guideSVG}
  ${seatSVG}
  ${shapeSVG}</svg>`;
}
function filters(){const e=current();return `<div class="filters"><label>公演日 <select id="date-filter">${opt('','全公演',state.date)}${e.dates.map(d=>opt(d,fmtDate(d),state.date)).join('')}</select></label><label>当選枠 <select id="channel-filter">${opt('*','すべて',state.channel)}${CHANNELS.map(c=>opt(c,c||'未指定',state.channel)).join('')}</select></label></div>`;}
function mapView(){
  const e=current(),v=venue(),l=layout(),rs=filtered(),rects=seatRects(rs,l,v),unique=rects,days=new Set(rs.map(r=>r.date));
  const shape=(e.shapes||[]).find(s=>s.id===state.selectedShape);
  const dims=l.effective;
  return `<div class="stats"><div class="stat"><small>回答数（表示中）</small><strong>${fmt(rs.length)} <small>件</small></strong></div><div class="stat"><small>座席数（重複除外）</small><strong>${fmt(unique.length)} <small>席</small></strong></div><div class="stat"><small>回答ブロック</small><strong>${new Set(rs.map(r=>r.block)).size} <small>個</small></strong></div><div class="stat"><small>対象公演日</small><strong>${days.size} <small>/ ${e.dates.length}日</small></strong></div></div>
  <div class="map-layout"><section class="panel map-panel"><div class="panel-header"><div><h2>座席マップ</h2><p class="subtle">${esc(v.name)} · ${v.width} × ${v.depth} m</p></div><div class="actions">${button('更新','reload','tiny')}${button('PNG出力','export-image','tiny')}</div></div>
  <div class="panel-body map-toolbar stack">${filters()}<div class="toolbar"><div class="map-modes" role="group" aria-label="表示モード">${[['seat','座席分布'],['block','ブロック分布'],['channel','当選枠'],['stage','ステージ予想']].map(([k,t])=>button(t,'display-mode',state.mode===k?'active':'',`data-mode="${k}" aria-pressed="${state.mode===k}"`)).join('')}</div><div class="filters"><label>拡大 <select id="zoom-select">${[50,75,100,150,200,300,400,600,800].map(n=>opt(String(n),n+'%',String(state.zoom))).join('')}</select></label><label class="check"><input id="guides-toggle" type="checkbox" ${state.guides?'checked':''}>番号表示</label></div></div></div>
  ${l.overflow?'<div class="notice" style="margin:0 12px 10px">ブロックの配置範囲が会場サイズを超えています。会場寸法・ブロック間隔・座席ピッチを確認してください。範囲外も表示しています。</div>':''}
  ${l.expanded?'<div class="notice" style="margin:0 12px 10px">回答が設定サイズを超えたため、欠落しないように配置範囲を拡張しました。</div>':''}
  ${l.mismatch?'<div class="notice" style="margin:0 12px 10px">異なるブロック名の形式が含まれています。別の段に表示しました。公演設定と回答内容を確認してください。</div>':''}
  ${l.sparseGuides?'<div class="notice" style="margin:0 12px 10px">配置範囲が大きいため、未回答ブロック枠の表示を省略しています。回答位置は保持しています。</div>':''}
  <div class="map-area">${svgMap(l,rects)}</div>
  <div class="legend">${state.mode==='channel'?CHANNELS.map(c=>`<span><i style="background:${COLORS[c]}"></i>${c||'未指定'}</span>`).join('')+'<span><i style="background:#45566e"></i>複数枠</span>':state.mode==='block'?'<span><i style="background:#627bc8"></i>回答あり・数字は実回答座席数</span>':'<span><i style="background:#7088c7"></i>回答あり</span>'}<span>点線＝配置枠（座席の補完なし）</span></div>
  </section><aside class="inspector">
  <section class="panel"><div class="panel-header"><h2>ステージ編集</h2></div><div class="panel-body stack">
  <button class="primary full" data-action="add-shape">＋ 図形を追加</button>
  <div class="shape-list">${(e.shapes||[]).map(s=>button(esc(s.label),'select-shape',s.id===state.selectedShape?'active':'',`data-id="${esc(s.id)}"`)).join('')||'<p class="caption">図形を追加してステージを配置できます。</p>'}</div>
  ${shape?`<form id="shape-edit" class="stack">${field('名称','label',shape.label,'text','required maxlength="60"')}${selectField('種類','type',Object.entries(types).filter(([k])=>k!=='candidate').map(([k,t])=>opt(k,t,shape.type)).join(''))}<div class="grid2">${field('左から (m)','x',shape.x,'number','min="0" step="0.1" required')}${field('前から (m)','y',shape.y,'number','min="0" step="0.1" required')}${field('幅 (m)','w',shape.w,'number','min="0.5" step="0.1" required')}${field('奥行 (m)','h',shape.h,'number','min="0.5" step="0.1" required')}</div>${field('回転 (°)','rotation',shape.rotation||0,'number','min="-360" max="360" step="1" required')}<div class="row"><button class="primary tiny" type="submit">適用</button>${button('削除','delete-shape','danger tiny')}</div></form>`:'<p class="caption">図形を選択すると位置・サイズ・回転を編集できます。マップ上でドラッグも可能です。</p>'}
  </div></section>
  <section class="panel"><div class="panel-header"><h2>ブロック配置</h2></div><div class="panel-body stack"><div class="grid-metrics"><div><span>固定グリッド</span><b>${dims.blockRows||'—'}段 × ${dims.blockCols||'—'}ブロック</b></div><div><span>基本ブロック</span><b>${dims.seatRows}列 × ${dims.seatCols}席</b></div></div><p class="caption">全公演の最大値から共通サイズを算出。欠番は詰めず、空白のまま保持します。</p>${button('基本サイズ・配置設定','edit-grid','full')}${button('現在のサイズを固定','fix-grid','tiny',!l.blocks.length||!dims.blockRows||!dims.blockCols?'disabled':'')}<div class="section-divider"></div><p class="caption">ブロック単位の調整</p><select id="block-select" aria-label="ブロックを選択"><option value="">ブロックを選択</option>${l.blocks.map(b=>opt(b.name,b.name,'')).join('')}</select><button data-action="edit-block" class="full">選択したブロックを編集</button>${button('自動配置に戻す','reset-blocks','ghost tiny')}</div></section>
  <section class="panel"><div class="panel-header"><h2>空白エリア推測</h2></div><div class="panel-body stack"><p class="caption">全公演の回答がない広い領域を候補表示。ステージがあることを保証するものではありません。</p>${button('空白候補を表示','predict','full')}${state.candidate.length?`<p class="caption">${state.candidate.length}件の空白候補を表示中</p>${button('候補を非表示','clear-predict','ghost tiny')}` :''}</div></section>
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
  app.innerHTML=`<div class="shell"><aside class="sidebar">${brand()}<div class="side-title">コンサート ${button('＋','new-event','tiny','aria-label="公演を登録"')}</div><nav class="navlist">${state.events.map(x=>`<button class="navitem ${x.id===state.eventId&&state.tab!=='venues'?'active':''}" data-action="event" data-id="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.artist)} · ${x.dates.length}公演</small></button>`).join('')||'<p class="caption">登録済み公演はありません</p>'}</nav>${button('会場管理','venues','navlink '+(state.tab==='venues'?'active':''))}<div class="sidebar-foot"><div class="statusline"><span class="statusdot ${state.store.demo?'demo':''}"></span>${state.store.demo?'ローカルプレビュー':'Firebase 接続済み'}</div><span>管理者 · v0.1.3</span>${state.store.demo?'':button('ログアウト','logout','tiny')}</div></aside>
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
function editGrid(){
  const e=current(),g=e.grid||{},l=layout(),d=l.effective;
  const autoField=(title,key,actual,max)=>field(title,key,g[key]??'','number',`min="1" max="${max}" step="1" placeholder="自動：${actual||'未設定'}"`);
  openModal('基本サイズ・配置設定',`<p class="caption">入力しない項目は全公演の回答から自動算出します。固定値以上の回答があれば、回答を欠落させないために範囲を拡張します。</p>${selectField('ブロック名の形式','mode',[['auto','自動判定'],['numbered','A1・A2・B1…'],['letters','A・B・C…']].map(([k,t])=>opt(k,t,g.mode||'auto')).join(''))}<div class="grid2">${autoField('縦ブロック段数','blockRows',d.blockRows,18278)}${autoField('横ブロック数','blockCols',d.blockCols,999)}${autoField('基本列数','seatRows',d.seatRows,200)}${autoField('基本番号数','seatCols',d.seatCols,300)}</div>${field('左側の余白 (m)','leftMargin',g.leftMargin??0,'number','min="0" max="300" step="0.1" required')}<p class="caption">A1から左詰めの固定位置。A1・A2形式ではアルファベットが縦、数字が横。A・B形式は横ブロック数で折り返します。手動位置の調整は保持されます。</p>`,async fd=>{await saveEvent({...e,grid:normalizeGrid(Object.fromEntries(fd))});toast('ブロック配置を保存しました');});
}
function editBlock(name){
  const b=layout().blocks.find(x=>x.name===name);if(!b){toast('ブロックを選択してください');return;}
  openModal(name+' ブロック調整',`<p class="caption">現在の回答最大値：${b.observedRows}列・${b.observedSeats}番。未回答の座席自体は描画されません。</p><div class="grid2">${field('列数','rows',b.rows,'number',`required min="${Math.max(1,b.observedRows)}" max="200"`)}${field('番号数','seats',b.seats,'number',`required min="${Math.max(1,b.observedSeats)}" max="300"`)}${field('左から (m)','x',b.x.toFixed(2),'number','min="0" step="0.01" required')}${field('前から (m)','y',b.y.toFixed(2),'number','min="0" step="0.01" required')}</div>`,async fd=>{const e=current();const o=Object.fromEntries([...fd].map(([k,v])=>[k,Number(v)]));await saveEvent({...e,overrides:{...e.overrides,[b.name]:o}});toast('ブロックを調整しました');});
}
function addShape(){
  const v=venue(),e=current();openModal('ステージ図形を追加',`${selectField('種類','type',Object.entries(types).filter(([k])=>k!=='candidate').map(([k,t])=>opt(k,t,'main')).join(''))}${field('名称（省略可）','label','','text','maxlength="60"')}<div class="grid2">${field('左から (m)','x',Math.round(v.width*.25),'number','min="0" step="0.1" required')}${field('前から (m)','y',1,'number','min="0" step="0.1" required')}${field('幅 (m)','w',Math.round(v.width*.5),'number','min="0.5" step="0.1" required')}${field('奥行 (m)','h',4,'number','min="0.5" step="0.1" required')}</div>`,async fd=>{const s=shapeData(fd,{id:uid(),rotation:0});state.selectedShape=s.id;state.mode='stage';await saveEvent({...e,shapes:[...(e.shapes||[]),s]});toast('図形を追加しました');});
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
  const svg=$('#seatmap');if(!svg)return;const vb=svg.viewBox.baseVal,v=venue(),copy=svg.cloneNode(true);
  const target=Math.max(2200,Math.ceil(vb.width/Math.min(v.seatWidth,v.rowPitch)*22)),ratio=vb.height/vb.width;
  const width=Math.max(1,Math.floor(Math.min(target,8192,8192/ratio,Math.sqrt(24000000/ratio)))),height=Math.max(1,Math.round(width*ratio));
  copy.removeAttribute('style');copy.setAttribute('width',width);copy.setAttribute('height',height);
  const blob=new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),img=new Image();
  img.onload=()=>{const c=document.createElement('canvas');c.width=width;c.height=height;c.getContext('2d').drawImage(img,0,0,width,height);c.toBlob(b=>{if(b)download('diamond-stage-map.png',b);else toast('画像を生成できませんでした');});URL.revokeObjectURL(url);};img.onerror=()=>{URL.revokeObjectURL(url);toast('画像を生成できませんでした');};img.src=url;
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
    case'select-shape':state.selectedShape=el.dataset.id;state.mode='stage';render();break;
    case'delete-shape':if(confirm('選択中の図形を削除しますか？')){const id=state.selectedShape;state.selectedShape='';await saveEvent({...e,shapes:e.shapes.filter(s=>s.id!==id)});}break;
    case'display-mode':state.mode=el.dataset.mode;render();break;
    case'edit-grid':editGrid();break;
    case'fix-grid':{const fixed=layout().effective;await saveEvent({...e,grid:normalizeGrid(fixed)});toast('現在の範囲・基本サイズを固定しました');break;}
    case'edit-block':editBlock($('#block-select').value);break;
    case'reset-blocks':if(confirm('すべてのブロック調整を解除しますか？'))await saveEvent({...e,overrides:{}});break;
    case'predict':state.mode='stage';state.candidate=predictEmptyAreas(seatRects(state.responses,layout(),venue()),venue());render();if(!state.candidate.length)toast('候補を出せる十分な回答がありません');break;
    case'clear-predict':state.candidate=[];render();break;
    case'login':{el.disabled=true;el.textContent='Google認証中…';try{await state.store.signIn();}catch(err){console.error(err);login(null,false,err);}finally{if(el.isConnected){el.disabled=false;el.textContent='Googleでログイン';}}break;}
    case'restart':location.reload();break;
    case'logout':await state.store.signOut();break;
  }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)doAction(el.dataset.action,el).catch(fail);});
document.addEventListener('change',e=>{const id=e.target.id;if(id==='date-filter'){state.date=e.target.value;state.page=1;state.candidate=[];render();}if(id==='channel-filter'){state.channel=e.target.value;state.page=1;state.candidate=[];render();}if(id==='guides-toggle'){state.guides=e.target.checked;render();}if(id==='zoom-select'){state.zoom=Number(e.target.value);render();}if(id==='file-input'){importCSV(e.target.files[0]).catch(fail);e.target.value='';}});
document.addEventListener('input',e=>{if(e.target.id==='response-search'){state.search=e.target.value;state.page=1;const pos=e.target.selectionStart;render();const i=$('#response-search');i.focus();i.setSelectionRange(pos,pos);}});
document.addEventListener('submit',e=>{if(e.target.id==='shape-edit'){e.preventDefault();const event=current(),s=event.shapes.find(s=>s.id===state.selectedShape);const changed=shapeData(new FormData(e.target),s);saveEvent({...event,shapes:event.shapes.map(x=>x.id===s.id?changed:x)}).then(()=>toast('図形を更新しました')).catch(fail);}});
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
    showLoading('diamond-stage を起動しています','接続設定を読み込んでいます。');
    state.store=await createStore({onPhase:showLoading});
    const form=new URL(location.href).searchParams.get('form');
    if(form!==null){if(!/^[a-zA-Z0-9-]{1,64}$/.test(form)){app.innerHTML='<main class="loading">無効なURLです。</main>';return;}await publicForm(form);return;}
    const resetSession=()=>{state.authEpoch++;responseLoad++;state.events=[];state.venues=[];state.responses=[];state.eventId='';state.selectedShape='';state.candidate=[];};
    state.store.authState(async(user,allowed)=>{
      resetSession();state.user=user;
      if(!allowed){login(user,allowed);return;}
      const epoch=state.authEpoch;
      if(!state.store.demo)showLoading('公演情報を読み込んでいます','会場設定・公演設定・座席データを取得しています。');
      try{await refresh('',epoch);}catch(err){if(epoch===state.authEpoch)showFailure(err,user,'公演データを読み込めませんでした');}
    },{onPhase:showLoading,onError:(err,user)=>{resetSession();state.user=user;showFailure(err,user);}});
  }catch(err){showFailure(err,null,'初期化に失敗しました');}
}
startup();
