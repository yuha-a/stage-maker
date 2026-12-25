import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutBlocks,drawingMetrics,moveBlocks,rotateBlocks,alignBlocks,resetPlacement,seatRects,blockTransform} from '../public/core.js';
const v={...drawingMetrics({name:'Test'}),seatWidth:1,rowPitch:1};
const rs=[{date:'2027-01-01',block:'A1',row:4,seat:2,channel:''},{date:'2027-01-01',block:'A2',row:2,seat:3,channel:''},{date:'2027-01-01',block:'B1',row:3,seat:1,channel:''}];
const saved={A1:{x:10,y:20,rows:4,seats:2},A2:{x:20,y:25,rows:2,seats:3,rotation:90},B1:{x:5,y:6,rows:3,seats:1}};
const blocks=o=>layoutBlocks(rs,v,o).blocks;
test('group move preserves relative positions, size, rotation and non-selected overrides',()=>{
  const selected=blocks(saved).slice(0,2);
  const next=moveBlocks(saved,selected,-100,-100);
  assert.deepEqual(next.A1,{x:0,y:0,rows:4,seats:2,rotation:0});
  assert.deepEqual(next.A2,{x:10,y:5,rows:2,seats:3,rotation:90});
  assert.deepEqual(next.B1,saved.B1);
  assert.equal(saved.A1.x,10);
});
test('rotation is clockwise about each block center and cycles back',()=>{
  let o=saved;
  for(let i=0;i<4;i++)o=rotateBlocks(o,blocks(o).slice(0,1),90);
  assert.equal(o.A1.rotation,0);assert.equal(o.A1.x,saved.A1.x);assert.equal(o.A1.y,saved.A1.y);
  const b=blocks(rotateBlocks(saved,blocks(saved).slice(0,1),90))[0];
  assert.deepEqual([b.x,b.y,b.displayW,b.displayH,b.rotation],[9,21,4,2,90]);
  assert.equal(blockTransform(b),'translate(13 21) rotate(90)');
});
test('horizontal and vertical packing respect rotated footprints and exact equal gaps',()=>{
  for(const kind of ['horizontal','vertical']){
    const horiz=kind==='horizontal';
    const next=alignBlocks(saved,blocks(saved),kind,2);
    const ordered=blocks(next).sort((a,b)=>horiz?a.x-b.x:a.y-b.y);
    for(let i=1;i<ordered.length;i++){
      const a=ordered[i-1],b=ordered[i];
      assert.equal(horiz?b.x-a.x-a.displayW:b.y-a.y-a.displayH,2);
      assert.equal(horiz?b.y:a.x,horiz?a.y:b.x);
    }
    assert.equal(seatRects(rs,layoutBlocks(rs,v,next),v).length,rs.length);
  }
});
test('left and top alignment preserve perpendicular coordinates; reset keeps dimensions',()=>{
  const left=alignBlocks(saved,blocks(saved),'left');assert.ok(blocks(left).every(b=>b.x===5));assert.equal(left.A1.y,20);
  const top=alignBlocks(saved,blocks(saved),'top');assert.ok(blocks(top).every(b=>b.y===6));assert.equal(top.A2.x,20);
  assert.deepEqual(resetPlacement(saved),{A1:{rows:4,seats:2},A2:{rows:2,seats:3},B1:{rows:3,seats:1}});
});
