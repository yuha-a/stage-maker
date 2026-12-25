import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

async function isolated(config,fn){
  const dir=await mkdtemp(join(tmpdir(),'diamond-stage-connection-'));
  try{
    await writeFile(join(dir,'package.json'),'{"type":"module"}');
    for(const f of ['app.js','store.js','core.js'])await copyFile(new URL('../public/'+f,import.meta.url),join(dir,f));
    await writeFile(join(dir,'firebase-config.js'),config);
    return await fn(dir);
  }finally{await rm(dir,{recursive:true,force:true});}
}
test('timeouts are bounded; success and original failures propagate',()=>isolated('export const firebaseConfig={};',async dir=>{
  const {withTimeout}=await import(pathToFileURL(join(dir,'store.js')).href);
  assert.equal(await withTimeout(Promise.resolve(42),'テスト',20),42);
  await assert.rejects(withTimeout(Promise.reject(new Error('オフライン')),'テスト',20),/オフライン/);
  await assert.rejects(withTimeout(new Promise(()=>{}),'管理者権限の確認',8),e=>e.code==='stage/timeout'&&e.message.includes('管理者権限の確認'));
}));
test('incomplete Firebase configuration fails without falling back to demo or contacting Firebase',()=>isolated('export const firebaseConfig={apiKey:"fake",projectId:"demo"};',async dir=>{
  const {createStore}=await import(pathToFileURL(join(dir,'store.js')).href);
  await assert.rejects(createStore(),e=>e.code==='stage/config'&&e.message.includes('appId')&&e.message.includes('authDomain'));
}));
test('startup renders a specific error instead of remaining stuck for partial config',()=>isolated('export const firebaseConfig={apiKey:"fake",projectId:"demo"};',async dir=>{
  globalThis.location={href:'https://example.github.io/diamond-stage/'};
  const app={innerHTML:''};const stub={innerHTML:'',textContent:'',classList:{add(){},remove(){}}};
  globalThis.document={querySelector:s=>s==='#app'?app:stub,addEventListener(){}};
  const oldError=console.error;console.error=()=>{};
  try{
    await import(pathToFileURL(join(dir,'app.js')).href);
    for(let i=0;i<20&&!app.innerHTML.includes('stage/config');i++)await new Promise(r=>setTimeout(r,5));
    assert.match(app.innerHTML,/初期化に失敗しました/);
    assert.match(app.innerHTML,/stage\/config/);
    assert.match(app.innerHTML,/再読み込み/);
  }finally{console.error=oldError;}
}));
