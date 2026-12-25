import test from 'node:test';
import assert from 'node:assert/strict';
import {filterConcerts} from '../public/core.js';
import {mkdtemp,copyFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('concert search matches title, venue, artist and date, including mixed fullwidth input',()=>{
  const venues=[{id:'v1',name:'Kアリーナ横浜'},{id:'v2',name:'東京ドーム'}];
  const events=[{id:'1',artist:'TEST Artist',title:'LIVE 2027',venueId:'v1',dates:['2027-01-01','2027-01-02']},{id:'2',artist:'OTHER',title:'Tour',venueId:'v2',dates:['2027-02-01']}];
  for(const q of ['Ｋアリーナ','test artist','live 2027','2027/01/02','kアリーナ 2027-01-01']){
    assert.deepEqual(filterConcerts(events,venues,q).map(e=>e.id),['1']);
  }
  assert.deepEqual(filterConcerts(events,venues,'東京ドーム').map(e=>e.id),['2']);
  assert.deepEqual(filterConcerts(events,venues,'not found'),[]);
  assert.deepEqual(filterConcerts(events,venues,'  '),events);
});
test('concert deletion closes the form first, batches child deletion, resumes on retry, and deletes parent last',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'stagemaker-delete-'));
  try{
    await writeFile(join(temp,'package.json'),'{"type":"module"}');
    for(const file of ['core.js','store.js'])await copyFile(new URL('../public/'+file,import.meta.url),join(temp,file));
    await writeFile(join(temp,'firebase-config.js'),'export const firebaseConfig={};');
    const {deleteConcertInBatches}=await import(pathToFileURL(join(temp,'store.js')).href);
    let ids=Array.from({length:923},(_,i)=>String(i)),other=['untouched'],closed=false,finished=false,failOnce=true;
    const calls=[];
    const ops={
      close:async id=>{assert.equal(id,'target');closed=true;calls.push('close');},
      nextResponses:async id=>{assert.equal(id,'target');assert.ok(closed);return ids.slice(0,400);},
      removeResponses:async(id,chunk)=>{assert.equal(id,'target');assert.ok(closed);assert.ok(chunk.length<=400);if(failOnce&&calls.includes(400)){failOnce=false;throw Error('interrupted');}calls.push(chunk.length);ids=ids.filter(x=>!chunk.includes(x));},
      finish:async id=>{assert.equal(id,'target');assert.equal(ids.length,0);finished=true;calls.push('finish');}
    };
    await assert.rejects(deleteConcertInBatches('target',ops),/interrupted/);
    assert.ok(closed);assert.equal(finished,false);assert.equal(ids.length,523);
    await deleteConcertInBatches('target',ops);
    assert.deepEqual(calls,['close',400,'close',400,123,'finish']);
    assert.deepEqual(other,['untouched']);assert.ok(finished);
  }finally{await rm(temp,{recursive:true,force:true});}
});
