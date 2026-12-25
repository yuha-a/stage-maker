import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeResponse,normalizeVenue,layoutBlocks,mergeSeats,seatRects,parseCSV,toCSV,predictEmptyAreas} from '../public/core.js';
const venue=normalizeVenue({name:'TEST',width:50,depth:40,columns:2,gap:2,rowGap:2,seatWidth:.5,rowPitch:1,front:4});
const date='2027-01-01',dates=[date,'2027-01-02'];const r=(block,row,seat,channel='',d=date)=>({date:d,block,row,seat,channel});
test('normalized response and validation',()=>{assert.equal(normalizeResponse(r('ａ１',1,5),dates).block,'A1');assert.throws(()=>normalizeResponse(r('A0',1,5),dates));assert.throws(()=>normalizeResponse(r('A1',0,5),dates));assert.throws(()=>normalizeResponse(r('A1',1,999),dates));assert.throws(()=>normalizeResponse(r('A1',1,1,'invalid'),dates));});
test('sparse seats are not filled; same-day and cross-day duplicates collapse in map',()=>{let rs=[r('A1',1,1),r('A1',1,2),r('A1',1,5),r('A1',1,5,'FC1次',dates[1])];let l=layoutBlocks(rs,venue);let rects=seatRects(rs,l,venue);assert.equal(rects.length,3);assert.equal(rects[2].x-rects[0].x,4*venue.seatWidth);assert.equal(rects[2].count,2);assert.equal(l.blocks[0].seats,5);assert.equal(rects[2].color,'#45566e');});
test('A-Z rows wrap at configured count, numbered rows grouped and numeric sort',()=>{let l=layoutBlocks([r('C',1,1),r('A',1,1),r('B',1,1)],venue);assert.equal(l.blocks[0].name,'A');assert.equal(l.blocks[1].y,l.blocks[0].y);assert.ok(l.blocks[2].y>l.blocks[1].y);l=layoutBlocks([r('A10',1,1),r('B1',1,1),r('A2',1,1)],venue);assert.deepEqual(l.blocks.map(b=>b.name),['A2','A10','B1']);assert.equal(l.blocks[0].y,l.blocks[1].y);assert.ok(l.blocks[2].y>l.blocks[1].y);});
test('overrides cannot erase an observed seat',()=>{let l=layoutBlocks([r('A',3,8)],venue,{A:{rows:2,seats:4,x:2,y:3}});assert.equal(l.blocks[0].rows,3);assert.equal(l.blocks[0].seats,8);assert.equal(l.blocks[0].x,2);});
test('CSV BOM, quoted fields, validation and round trip',()=>{const data=[r('A1',1,1,'FC1次')];assert.deepEqual(normalizeResponse(parseCSV(toCSV(data))[0].data,dates),data[0]);assert.equal(parseCSV('参加日,ブロック,列,番号,当選枠\n2027-01-01,A,1,2,')[0].data.block,'A');assert.throws(()=>parseCSV('foo\n1'));});
test('empty-area heuristic returns only candidates and no fabricated seats',()=>{const rs=Array.from({length:8},(_,i)=>r('A1',1,i+1));const rects=seatRects(rs,layoutBlocks(rs,venue),venue);const cs=predictEmptyAreas(rects,venue);assert.ok(cs.length<=3);assert.ok(cs.length>0);for(const c of cs){assert.equal(c.type,'candidate');assert.ok(c.x>=0&&c.y>=0&&c.x+c.w<=venue.width+.001&&c.y+c.h<=venue.depth+.001);for(const s of rects)assert.ok(c.x+c.w<=s.x+.0001||s.x+s.w<=c.x+.0001||c.y+c.h<=s.y+.0001||s.y+s.h<=c.y+.0001);}});

test('numbered grid keeps missing blocks and missing letter rows in their absolute positions',()=>{
  const li=layoutBlocks([r('A1',1,1),r('A3',1,5),r('C3',15,12)],venue);
  assert.equal(li.effective.blockRows,3);assert.equal(li.effective.blockCols,3);
  assert.equal(li.basicRows,15);assert.equal(li.basicSeats,12);
  const a1=li.blocks.find(b=>b.name==='A1'),a3=li.blocks.find(b=>b.name==='A3'),c3=li.blocks.find(b=>b.name==='C3');
  assert.equal(a3.x-a1.x,2*(12*venue.seatWidth+venue.gap));
  assert.equal(c3.y-a3.y,2*(15*venue.rowPitch+venue.rowGap));
  assert.equal(a1.w,a3.w);assert.equal(a1.h,c3.h);
  assert.equal(li.slots.length,9);assert.equal(li.slots.find(b=>b.name==='A2').observed,false);assert.equal(li.slots.find(b=>b.name==='B3').observed,false);
  assert.equal(seatRects([r('A1',1,1),r('A3',1,5),r('C3',15,12)],li,venue).length,3);
});
test('letters-only grid preserves missing letters and row wrapping',()=>{
  const li=layoutBlocks([r('A',1,1),r('D',2,2),r('F',1,1)],venue,{}, {mode:'letters',blockCols:3,blockRows:2,seatRows:4,seatCols:5});
  assert.equal(li.blocks.find(b=>b.name==='D').gridRow,1);assert.equal(li.blocks.find(b=>b.name==='D').gridCol,0);
  assert.equal(li.blocks.find(b=>b.name==='F').gridCol,2);assert.equal(li.slots.find(b=>b.name==='C').observed,false);
});
test('fixed block bounds and dimensions maintain position as additional answers arrive',()=>{
  const g={mode:'numbered',blockRows:6,blockCols:19,seatRows:15,seatCols:12,leftMargin:1};
  const before=layoutBlocks([r('C7',1,1)],venue,{},g);
  const after=layoutBlocks([r('C7',1,1),r('A2',3,5),r('F19',15,12)],venue,{},g);
  for(const key of ['x','y','w','h'])assert.equal(before.blocks[0][key],after.blocks.find(b=>b.name==='C7')[key]);
  assert.equal(after.slots.length,114);assert.equal(after.slots.find(b=>b.name==='B8').observed,false);
});
test('fixed bounds expand rather than discard out-of-range actual seats',()=>{
  const li=layoutBlocks([r('C3',16,13)],venue,{}, {mode:'numbered',blockRows:1,blockCols:1,seatRows:15,seatCols:12});
  assert.equal(li.expanded,true);assert.equal(li.basicRows,16);assert.equal(li.basicSeats,13);
  assert.equal(seatRects([r('C3',16,13)],li,venue).length,1);
});
test('manual block size and location remain adjustable without producing seat records',()=>{
  const rs=[r('A1',1,1),r('A2',6,8)],li=layoutBlocks(rs,venue,{A1:{x:3,y:4,rows:2,seats:2}},{seatRows:15,seatCols:12});
  const b=li.blocks.find(b=>b.name==='A1');assert.equal(b.rows,2);assert.equal(b.seats,2);assert.equal(b.x,3);assert.equal(b.y,4);assert.equal(seatRects(rs,li,venue).length,2);
});
test('very large grid avoids generating millions of unobserved slots',()=>{
  const li=layoutBlocks([r('ZZZ999',1,1)],venue);assert.equal(li.sparseGuides,true);assert.equal(li.slots.length,1);assert.equal(li.blocks[0].gridRow,18277);assert.equal(li.blocks[0].gridCol,998);
});
test('mixed naming formats are kept separate, not overlaid',()=>{
  const li=layoutBlocks([r('A',1,1),r('A1',1,1)],venue);
  assert.equal(li.mixed,true);assert.equal(li.mismatch,true);assert.ok(li.blocks.find(b=>b.name==='A').y>li.blocks.find(b=>b.name==='A1').y);
});
