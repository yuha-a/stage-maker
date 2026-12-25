import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('admin screen renders fixed-grid slots, modes, filtering, zoom and stage without reference errors',async()=>{
  const dates=['2027-01-09','2027-01-10'];
  const venue={id:'v',name:'架空テスト会場',width:160,depth:100,columns:19,gap:1,rowGap:1,seatWidth:.5,rowPitch:.8,front:3};
  const e={id:'t',artist:'TEST',title:'テスト公演',venueId:'v',dates,formOpen:true,grid:{mode:'numbered',blockRows:6,blockCols:19,seatRows:15,seatCols:12},overrides:{},shapes:[{id:'shape1',type:'main',label:'仮ステージ',x:10,y:1,w:10,h:2,rotation:0}]};
  const rs=[{id:'r1',date:dates[0],block:'A1',row:1,seat:1,channel:'FC1次'},{id:'r2',date:dates[0],block:'A1',row:1,seat:5,channel:'FC2次'},{id:'r3',date:dates[1],block:'B3',row:15,seat:12,channel:''},{id:'r4',date:dates[1],block:'C19',row:1,seat:1,channel:'カラモバ1次'}];
  const data=new Map([['diamond-stage-v010-local',JSON.stringify({venues:[venue],events:[e],responses:{t:rs}})]]);
  globalThis.localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v))};
  globalThis.location={href:'https://example.github.io/diamond-stage/'};
  const mock=()=>({innerHTML:'',textContent:'',classList:{add(){},remove(){}}});
  const app=mock(),modal={...mock(),open:false,showModal(){this.open=true;}},body=mock(),toast=mock(),listeners={},form={};
  globalThis.document={querySelector(s){return {'#app':app,'#modal':modal,'#modal-body':body,'#toast':toast,'#modal-form':form}[s]||null;},addEventListener(k,fn){listeners[k]=fn;}};
  // Never load the developer's configured Firebase project during a smoke test.
  const temp=await mkdtemp(join(tmpdir(),'diamond-stage-smoke-'));
  try {
    await writeFile(join(temp,'package.json'),'{"type":"module"}');
    for(const file of ['app.js','core.js','store.js'])await copyFile(new URL('../public/'+file,import.meta.url),join(temp,file));
    await writeFile(join(temp,'firebase-config.js'),'export const firebaseConfig={}; export const appCheckSiteKey="";');
    await import(pathToFileURL(join(temp,'app.js')).href);
  } finally { await rm(temp,{recursive:true,force:true}); }
  for(let tries=0;tries<20&&!app.innerHTML.includes('seatmap');tries++)await new Promise(r=>setTimeout(r,5));
  assert.match(app.innerHTML,/id="seatmap"/,app.innerHTML.slice(0,200));
  const initial=app.innerHTML;
  assert.match(initial,/data-slot="A2" data-observed="false"/);
  assert.match(initial,/data-slot="B3" data-observed="true"/);
  assert.match(initial,/data-slot="F19" data-observed="false"/);
  assert.match(initial,/data-seat="A1\|1\|1"/);
  assert.match(initial,/data-seat="A1\|1\|5"/);
  assert.doesNotMatch(initial,/data-seat="A1\|1\|[234]"/);
  assert.equal((initial.match(/data-seat="/g)||[]).length,4);
  function mode(name){const el={dataset:{action:'display-mode',mode:name}};listeners.click({target:{closest:()=>el}});}
  mode('block');assert.doesNotMatch(app.innerHTML,/data-seat="/);assert.match(app.innerHTML,/data-slot="B3"/);
  mode('channel');assert.match(app.innerHTML,/data-seat="A1\|1\|1" fill="#4e75d5"/);
  mode('stage');assert.match(app.innerHTML,/data-shape="shape1"/);
  mode('seat');assert.doesNotMatch(app.innerHTML,/data-shape="shape1"/);
  listeners.change({target:{id:'date-filter',value:dates[0]}});
  assert.equal((app.innerHTML.match(/data-seat="/g)||[]).length,2);
  assert.match(app.innerHTML,/data-slot="B3" data-observed="true"/);
  const originalRect=initial.match(/<rect[^>]+data-seat="A1\|1\|5"[^>]*>/)?.[0];assert.ok(originalRect);assert.ok(app.innerHTML.includes(originalRect));
  listeners.change({target:{id:'zoom-select',value:'300'}});
  assert.match(app.innerHTML,/style="width:300%;/);
  listeners.change({target:{id:'guides-toggle',checked:false}});
  assert.match(app.innerHTML,/data-seat="A1\|1\|1"/);
  const copy={dataset:{action:'copy-link'}};
  listeners.click({target:{closest:()=>copy}});
  assert.match(body.innerHTML,/https:\/\/example\.github\.io\/diamond-stage\/\?form=t/);
});
