import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeResponse,normalizeVenue,layoutBlocks,mergeSeats,seatRects,parseCSV,toCSV,autoLayout,drawingMetrics} from '../public/core.js';
const venue={...drawingMetrics(normalizeVenue({name:'TEST'})),width:50,depth:40,columns:2,gap:2,rowGap:2,seatWidth:.5,rowPitch:1,front:4};
const date='2027-01-01',dates=[date,'2027-01-02'];const r=(block,row,seat,channel='',d=date)=>({date:d,block,row,seat,channel});
test('normalized response and validation',()=>{assert.equal(normalizeResponse(r('ａ１',1,5),dates).block,'A1');assert.throws(()=>normalizeResponse(r('A0',1,5),dates));assert.throws(()=>normalizeResponse(r('A1',0,5),dates));assert.throws(()=>normalizeResponse(r('A1',1,999),dates));assert.throws(()=>normalizeResponse(r('A1',1,1,'invalid'),dates));});
test('sparse seats are not filled; same-day and cross-day duplicates collapse in map',()=>{let rs=[r('A1',1,1),r('A1',1,2),r('A1',1,5),r('A1',1,5,'FC1次',dates[1])];let l=layoutBlocks(rs,venue);let rects=seatRects(rs,l,venue);assert.equal(rects.length,3);assert.equal(rects[2].x-rects[0].x,4*venue.seatWidth);assert.equal(rects[2].count,2);assert.equal(l.blocks[0].seats,5);assert.equal(rects[2].color,'#45566e');});
test('A-Z rows wrap at configured count, numbered rows grouped and numeric sort',()=>{let l=layoutBlocks([r('C',1,1),r('A',1,1),r('B',1,1)],venue);assert.equal(l.blocks[0].name,'A');assert.equal(l.blocks[1].y,l.blocks[0].y);assert.ok(l.blocks[2].y>l.blocks[1].y);l=layoutBlocks([r('A10',1,1),r('B1',1,1),r('A2',1,1)],venue);assert.deepEqual(l.blocks.map(b=>b.name),['A2','A10','B1']);assert.equal(l.blocks[0].y,l.blocks[1].y);assert.ok(l.blocks[2].y>l.blocks[1].y);});
test('overrides cannot erase an observed seat',()=>{let l=layoutBlocks([r('A',3,8)],venue,{A:{rows:2,seats:4,x:2,y:3}});assert.equal(l.blocks[0].rows,3);assert.equal(l.blocks[0].seats,8);assert.equal(l.blocks[0].x,2);});
test('CSV BOM, quoted fields, validation and round trip',()=>{const data=[r('A1',1,1,'FC1次')];assert.deepEqual(normalizeResponse(parseCSV(toCSV(data))[0].data,dates),data[0]);assert.equal(parseCSV('参加日,ブロック,列,番号,当選枠\n2027-01-01,A,1,2,')[0].data.block,'A');assert.throws(()=>parseCSV('foo\n1'));});

test('numbered grid keeps numeric gaps but compacts unused letter rows',()=>{
  const li=layoutBlocks([r('A1',1,1),r('A3',1,5),r('C3',15,12)],venue);
  assert.equal(li.effective.blockRows,2);assert.equal(li.effective.blockCols,3);
  assert.equal(li.basicRows,15);assert.equal(li.basicSeats,12);
  const a1=li.blocks.find(b=>b.name==='A1'),a3=li.blocks.find(b=>b.name==='A3'),c3=li.blocks.find(b=>b.name==='C3');
  assert.equal(a3.x-a1.x,2*(12*venue.seatWidth+venue.gap));
  assert.equal(c3.y-a3.y,15*venue.rowPitch+venue.rowGap);
  assert.equal(a1.w,a3.w);assert.equal(a1.h,c3.h);
  assert.equal(li.slots.length,6);assert.equal(li.slots.find(b=>b.name==='A2').observed,false);assert.equal(li.slots.find(b=>b.name==='B3'),undefined);
  assert.equal(seatRects([r('A1',1,1),r('A3',1,5),r('C3',15,12)],li,venue).length,3);
});
test('letters-only grid skips missing letters and respects row wrapping',()=>{
  const li=layoutBlocks([r('A',1,1),r('D',2,2),r('F',1,1),r('W',1,1)],venue,{}, {mode:'letters',blockCols:3,blockRows:2,seatRows:4,seatCols:5});
  assert.equal(li.blocks.find(b=>b.name==='D').gridRow,0);assert.equal(li.blocks.find(b=>b.name==='D').gridCol,1);
  assert.equal(li.blocks.find(b=>b.name==='F').gridCol,2);assert.equal(li.slots.find(b=>b.name==='C'),undefined);assert.equal(li.blocks.find(b=>b.name==='W').gridRow,1);
});
test('fixed grid retains dimensions and manual coordinates when new letters arrive',()=>{
  const g={mode:'numbered',blockRows:6,blockCols:19,seatRows:15,seatCols:12,leftMargin:1};
  const overrides={C7:{x:42,y:21,rotation:90}};
  const before=layoutBlocks([r('C7',1,1)],venue,overrides,g);
  const after=layoutBlocks([r('C7',1,1),r('A2',3,5),r('F19',15,12)],venue,overrides,g);
  for(const key of ['x','y','w','h'])assert.equal(before.blocks[0][key],after.blocks.find(b=>b.name==='C7')[key]);
  assert.equal(after.slots.length,57);assert.equal(after.slots.find(b=>b.name==='B8'),undefined);assert.equal(after.width,before.width);assert.equal(after.height,before.height);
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
  const li=layoutBlocks([r('ZZZ999',1,1),r('A1',1,1)],venue);assert.equal(li.sparseGuides,true);assert.equal(li.slots.length,2);assert.equal(li.blocks[1].gridRow,1);assert.equal(li.blocks[1].gridCol,998);
});
test('mixed naming formats are kept separate, not overlaid',()=>{
  const li=layoutBlocks([r('A',1,1),r('A1',1,1)],venue);
  assert.equal(li.mixed,true);assert.equal(li.mismatch,true);assert.ok(li.blocks.find(b=>b.name==='A').y>li.blocks.find(b=>b.name==='A1').y);
});

test('venue registration only requires a nonempty name; no dimensions are stored',()=>{
  assert.deepEqual(normalizeVenue({name:' Kアリーナ横浜 '}),{name:'Kアリーナ横浜'});
  assert.deepEqual(normalizeVenue({name:'会場',width:50,depth:60}),{name:'会場'});
  assert.throws(()=>normalizeVenue({name:' '}));
});
test('automatic extent ignores legacy venue dimensions and covers all observed and missing block positions',()=>{
  const rs=[r('A1',1,1),r('A3',15,12),r('F19',7,2)];
  const a=autoLayout(rs,{name:'会場',width:5,depth:5});
  const b=autoLayout(rs,{name:'会場'});
  assert.equal(a.venue.width,b.venue.width);assert.equal(a.venue.depth,b.venue.depth);
  assert.equal(a.layout.effective.blockCols,19);assert.equal(a.layout.effective.blockRows,2);
  assert.equal(a.layout.overflow,false);assert.equal(a.layout.slots.find(x=>x.name==='A2').observed,false);
  const rects=seatRects(rs,a.layout,a.venue);assert.equal(rects.length,3);
  for(const x of rects){assert.ok(x.x+x.w<=a.venue.width);assert.ok(x.y+x.h<=a.venue.depth);}
});
test('empty venue and manual grid render without dimensions; legacy stage overlays never expand the canvas',()=>{
  const empty=autoLayout([],{name:'会場'});assert.ok(empty.venue.width>0&&empty.venue.depth>0);assert.equal(empty.layout.blocks.length,0);
  const grid={mode:'numbered',blockRows:6,blockCols:19,seatRows:15,seatCols:12};
  const planned=autoLayout([],{name:'会場'},{},grid);assert.equal(planned.layout.slots.length,0);assert.equal(planned.layout.effective.blockRows,6);assert.equal(planned.layout.effective.blockCols,19);assert.equal(planned.layout.blocks.length,0);
  const shape={x:500,y:200,w:20,h:10,rotation:0};
  const legacy=autoLayout([],{name:'会場'},{},grid,[shape]);
  assert.deepEqual(legacy,planned);
});
test('legacy spacing and manually saved block positions remain usable without physical floor dimensions',()=>{
  const legacy={name:'会場',width:80,depth:65,columns:9,gap:2,rowGap:3,seatWidth:.6,rowPitch:.9,front:7};
  const g=autoLayout([r('A1',3,4)],legacy,{A1:{x:15,y:12,rows:5,seats:8}});
  const b=g.layout.blocks[0];assert.equal(b.x,15);assert.equal(b.y,12);assert.equal(b.w,8*.6);assert.equal(g.venue.gap,2);
  assert.equal(seatRects([r('A1',3,4)],g.layout,g.venue).length,1);
});

test('rotating a block rotates seat locations and preserves every actual response',()=>{
  const rs=[r('A1',1,1),r('A1',3,4)];
  const expected={
    0:[[10,20,.5,1],[11.5,22,.5,1]],
    90:[[12,20,1,.5],[10,21.5,1,.5]],
    180:[[11.5,22,.5,1],[10,20,.5,1]],
    270:[[10,21.5,1,.5],[12,20,1,.5]]
  };
  for(const rotation of [0,90,180,270]){
    const l=layoutBlocks(rs,venue,{A1:{x:10,y:20,rotation}});
    const b=l.blocks[0];assert.equal(b.displayW,rotation%180?3:2);assert.equal(b.displayH,rotation%180?2:3);
    assert.deepEqual(seatRects(rs,l,venue).map(s=>[s.x,s.y,s.w,s.h]),expected[rotation]);
    assert.deepEqual(seatRects(rs,l,venue).map(s=>[s.row,s.seat]),[[1,1],[3,4]]);
  }
  assert.equal(layoutBlocks(rs,venue,{A1:{rotation:45}}).blocks[0].rotation,0);
});
test('manual rotated extent includes rotated blocks beyond the original grid',()=>{
  const rs=[r('A1',15,12)];
  const a=autoLayout(rs,{name:'TEST'},{A1:{x:100,y:100,rotation:90}});
  const b=a.layout.blocks[0];assert.ok(a.venue.width>=b.x+b.displayW);assert.ok(a.venue.depth>=b.y+b.displayH);
  assert.equal(b.displayW,15*.8);assert.equal(b.displayH,12*.5);
});

test('E and W only are adjacent and do not enlarge the automatic grid',()=>{
  const rs=[r('E',10,12),r('W',10,12)];
  const actual=autoLayout(rs,{name:'Test'}),reference=autoLayout([r('A',10,12),r('B',10,12)],{name:'Test'});
  assert.equal(actual.layout.effective.blockCols,2);assert.equal(actual.layout.effective.blockRows,1);
  assert.equal(actual.layout.blocks[1].x-actual.layout.blocks[0].x,actual.layout.slotW+actual.venue.gap);
  assert.equal(actual.venue.width,reference.venue.width);assert.equal(actual.venue.depth,reference.venue.depth);
  assert.deepEqual(actual.layout.slots.map(b=>b.name),['E','W']);
});
test('E2 and W4 occupy two adjacent letter rows, retaining numeric gaps',()=>{
  const actual=autoLayout([r('E2',1,2),r('W4',1,2)],{name:'Test'});
  const [e,w]=actual.layout.blocks;
  assert.equal(e.gridRow,0);assert.equal(w.gridRow,1);assert.equal(e.gridCol,1);assert.equal(w.gridCol,3);
  assert.ok(Math.abs(w.y-e.y-(actual.layout.slotH+actual.venue.rowGap))<1e-9);
  assert.equal(actual.layout.slots.length,8);assert.equal(actual.layout.slots.find(b=>b.name==='E1').observed,false);
  assert.ok(actual.layout.slots.every(b=>/^[EW]/.test(b.name)));
});
test('multi-letter names compact in alphabetical spreadsheet order',()=>{
  const li=layoutBlocks([r('ZZZ',1,1),r('AA',1,1),r('Z',1,1)],venue);
  assert.deepEqual(li.blocks.map(b=>b.name),['Z','AA','ZZZ']);
  assert.deepEqual(li.blocks.map(b=>[b.gridRow,b.gridCol]),[[0,0],[0,1],[1,0]]);
});
