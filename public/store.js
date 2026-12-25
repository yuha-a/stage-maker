import {firebaseConfig,appCheckSiteKey} from './firebase-config.js';
import {uid} from './core.js';
const KEY='diamond-stage-v010-local';
export const configured=Boolean(firebaseConfig.apiKey&&firebaseConfig.projectId&&firebaseConfig.appId);
const wait=()=>Promise.resolve();
export function sample(){
  const venue={id:'sample-venue',name:'サンプルアリーナ（架空）',width:52,depth:43,columns:6,gap:2.4,rowGap:2.1,seatWidth:.53,rowPitch:.82,front:7};
  const dates=['2027-01-09','2027-01-10'];
  const sampleOverrides=Object.fromEntries(['B','C'].flatMap(prefix=>[1,2,5,6].map(c=>[prefix+c,{x:Math.round((2.51+(c-1)*8.23)*100)/100}])));
  const event={id:'sample-event',artist:'DEMO ARTIST',title:'DIAMOND LIVE 2027',venueId:venue.id,dates,formOpen:true,overrides:sampleOverrides,shapes:[{id:'stage-a',type:'main',label:'メインステージ（仮）',x:10,y:1,w:32,h:4,rotation:0}]};
  const responses=[];const channels=['FC1次','FC2次','カラモバ1次','カラモバ2次',''];
  for(let b=0;b<4;b++)for(let c=1;c<=6;c++){
    if((b===1||b===2)&&(c===3||c===4))continue;
    const block=String.fromCharCode(65+b)+c;
    for(let row=1;row<=8;row++)for(let seat=1;seat<=11;seat++){
      if((row*13+seat*7+b*3+c*11)%11<3||((b===2&&c===5)&&seat<3))continue;
      const day=(row+seat+c)%2;
      responses.push({id:'sample-'+block+'-'+row+'-'+seat,date:dates[day],block,row,seat,channel:channels[(row*7+seat+b+c)%5],createdAt:0});
      if((row+seat)%17===0)responses.push({id:'sample2-'+block+'-'+row+'-'+seat,date:dates[1-day],block,row,seat,channel:channels[(row+seat)%5],createdAt:0});
    }
  }
  return {venues:[venue],events:[event],responses:{[event.id]:responses}};
}
export async function createStore(){
  if(!configured){
    let db;try{db=JSON.parse(localStorage.getItem(KEY)||'null')||sample();}catch{db=sample();}
    const read=()=>{try{db=JSON.parse(localStorage.getItem(KEY)||'null')||db;}catch{}return db;};
    const save=()=>localStorage.setItem(KEY,JSON.stringify(db));save();
    return {demo:true,authState:cb=>cb({uid:'local-preview',displayName:'ローカルプレビュー'},true),signIn:wait,signOut:wait,
      listVenues:async()=>read().venues,listEvents:async()=>read().events,
      putVenue:async v=>{read();db.venues=db.venues.filter(x=>x.id!==v.id).concat(v);save();},
      putEvent:async e=>{read();db.events=db.events.filter(x=>x.id!==e.id).concat(e);save();},
      listResponses:async id=>read().responses[id]||[],
      putResponses:async(id,rs)=>{read();let xs=db.responses[id]||[];const ids=new Set(rs.map(r=>r.id));db.responses[id]=xs.filter(r=>!ids.has(r.id)).concat(rs);save();},
      deleteResponse:async(id,rid)=>{read();db.responses[id]=(db.responses[id]||[]).filter(r=>r.id!==rid);save();},
      getForm:async id=>{const e=read().events.find(x=>x.id===id&&x.formOpen);return e?{title:e.title,artist:e.artist,venue:db.venues.find(x=>x.id===e.venueId)?.name||'',dates:e.dates,open:true}:null;},
      submit:async(id,r)=>{read();if(!db.events.find(e=>e.id===id&&e.formOpen&&e.dates.includes(r.date)))throw Error('回答受付が終了しました');db.responses[id]=(db.responses[id]||[]).concat({...r,id:uid(),createdAt:Date.now()});save();}
    };
  }
  const base='https://www.gstatic.com/firebasejs/10.12.5/';
  const [a,auth,f]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]);
  const app=a.initializeApp(firebaseConfig);
  if(appCheckSiteKey){const ac=await import(base+'firebase-app-check.js');ac.initializeAppCheck(app,{provider:new ac.ReCaptchaEnterpriseProvider(appCheckSiteKey),isTokenAutoRefreshEnabled:true});}
  const au=auth.getAuth(app), db=f.getFirestore(app);
  const doc=(...p)=>f.doc(db,...p), collection=(...p)=>f.collection(db,...p);
  const readList=async(...p)=>(await f.getDocs(collection(...p))).docs.map(d=>({...d.data(),id:d.id}));
  const omitId=o=>{const {id,...rest}=o;return rest;};
  const set=async(p,value)=>f.setDoc(doc(...p),omitId(value));
  return {demo:false,
    authState:cb=>auth.onAuthStateChanged(au,async user=>{let allowed=false;try{if(user)allowed=(await f.getDoc(doc('admins',user.uid))).exists();}catch(e){console.error(e);}cb(user,allowed);}),
    signIn:()=>auth.signInWithPopup(au,new auth.GoogleAuthProvider()),signOut:()=>auth.signOut(au),
    listVenues:()=>readList('venues'),listEvents:()=>readList('concerts'),
    putVenue:v=>set(['venues',v.id],v),
    putEvent:async e=>{const vs=await f.getDoc(doc('venues',e.venueId));const batch=f.writeBatch(db);batch.set(doc('concerts',e.id),omitId(e));batch.set(doc('publicForms',e.id),{artist:e.artist,title:e.title,venue:vs.data()?.name||'',dates:e.dates,open:e.formOpen});await batch.commit();},
    listResponses:id=>readList('concerts',id,'responses'),
    putResponses:async(id,rs)=>{for(let i=0;i<rs.length;i+=400){const batch=f.writeBatch(db);for(const r of rs.slice(i,i+400))batch.set(doc('concerts',id,'responses',r.id),{...omitId(r),createdAt:r.createdAt||Date.now()});await batch.commit();}},
    deleteResponse:(id,rid)=>f.deleteDoc(doc('concerts',id,'responses',rid)),
    getForm:async id=>{const d=await f.getDoc(doc('publicForms',id));return d.exists()?d.data():null;},
    submit:(id,r)=>f.setDoc(doc('concerts',id,'responses',uid()),{...r,createdAt:f.serverTimestamp()})
  };
}
