import * as configModule from './firebase-config.js?v=0.1.7';
const firebaseConfig=configModule.firebaseConfig||{};
const appCheckSiteKey=configModule.appCheckSiteKey||'';
import {uid} from './core.js?v=0.1.7';
const KEY='diamond-stage-v010-local';
const required=['apiKey','authDomain','projectId','appId'];
const missing=required.filter(k=>typeof firebaseConfig[k]!=='string'||!firebaseConfig[k].trim());
export const configured=missing.length===0;
export function withTimeout(promise,label,ms=18000){
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{const error=new Error(label+'に時間がかかっています。通信状況とFirebase設定を確認してください。');error.code='stage/timeout';reject(error);},ms);});
  return Promise.race([Promise.resolve(promise),timeout]).finally(()=>clearTimeout(timer));
}
const wait=()=>Promise.resolve();
export function sample(){
  const venue={id:'sample-venue',name:'サンプルアリーナ（架空）',width:52,depth:43,columns:6,gap:2.4,rowGap:2.1,seatWidth:.53,rowPitch:.82,front:7};
  const dates=['2027-01-09','2027-01-10'];
  const event={id:'sample-event',artist:'DEMO ARTIST',title:'DIAMOND LIVE 2027',venueId:venue.id,dates,formOpen:true,grid:{mode:"numbered",blockRows:4,blockCols:6,seatRows:8,seatCols:11,leftMargin:2.51},overrides:{}};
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
// Firestore does not cascade document deletion into subcollections.
 // Close the form first; leave the marked concert available for retry if interrupted.
export async function deleteConcertInBatches(id,ops){
  await ops.close(id);
  for(;;){
    const ids=await ops.nextResponses(id);
    if(!ids.length)break;
    await ops.removeResponses(id,ids);
  }
  await ops.finish(id);
}
export async function createStore({onPhase=()=>{}}={}){
  if(!configModule.firebaseConfig||(!configured&&missing.length<required.length)){
    const error=new Error('firebase-config.js の未設定項目：'+missing.join(', '));error.code='stage/config';throw error;
  }
  if(!configured){
    let db;try{db=JSON.parse(localStorage.getItem(KEY)||'null')||sample();}catch{db=sample();}
    const read=()=>{try{db=JSON.parse(localStorage.getItem(KEY)||'null')||db;}catch{}return db;};
    const save=()=>localStorage.setItem(KEY,JSON.stringify(db));save();
    return {demo:true,authState:cb=>cb({uid:'local-preview',displayName:'ローカルプレビュー'},true),signIn:wait,signOut:wait,
      listVenues:async()=>read().venues,listEvents:async()=>read().events,
      putVenue:async v=>{read();db.venues=db.venues.filter(x=>x.id!==v.id).concat(v);save();},
      putEvent:async e=>{read();db.events=db.events.filter(x=>x.id!==e.id).concat(e);save();},
      deleteEvent:async id=>{read();db.events=db.events.filter(e=>e.id!==id);delete db.responses[id];save();},
      putLayout:async(id,overrides)=>{read();const e=db.events.find(x=>x.id===id);if(!e)throw Error('公演が見つかりません');e.overrides=overrides;save();},
      listResponses:async id=>read().responses[id]||[],
      putResponses:async(id,rs)=>{read();let xs=db.responses[id]||[];const ids=new Set(rs.map(r=>r.id));db.responses[id]=xs.filter(r=>!ids.has(r.id)).concat(rs);save();},
      deleteResponse:async(id,rid)=>{read();db.responses[id]=(db.responses[id]||[]).filter(r=>r.id!==rid);save();},
      getForm:async id=>{const e=read().events.find(x=>x.id===id&&x.formOpen);return e?{title:e.title,artist:e.artist,venue:db.venues.find(x=>x.id===e.venueId)?.name||'',dates:e.dates,open:true}:null;},
      submit:async(id,r)=>{read();if(!db.events.find(e=>e.id===id&&e.formOpen&&e.dates.includes(r.date)))throw Error('回答受付が終了しました');db.responses[id]=(db.responses[id]||[]).concat({...r,id:uid(),createdAt:Date.now()});save();}
    };
  }
  const base='https://www.gstatic.com/firebasejs/10.12.5/';
  onPhase('Firebase SDKを読み込んでいます','Firebaseのライブラリを取得しています。');
  const [a,auth,f]=await withTimeout(Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]),'Firebase SDKの読み込み',20000);
  const app=a.initializeApp(firebaseConfig);
  if(appCheckSiteKey){onPhase('App Checkを初期化しています','公開ドメインの設定を確認しています。');const ac=await withTimeout(import(base+'firebase-app-check.js'),'App Checkの読み込み',20000);ac.initializeAppCheck(app,{provider:new ac.ReCaptchaEnterpriseProvider(appCheckSiteKey),isTokenAutoRefreshEnabled:true});}
  const au=auth.getAuth(app), db=f.getFirestore(app);
  const doc=(...p)=>f.doc(db,...p), collection=(...p)=>f.collection(db,...p);
  const readList=async(...p)=>(await withTimeout(f.getDocsFromServer(collection(...p)),'Firestoreのデータ読み込み')).docs.map(d=>({...d.data(),id:d.id}));
  const omitId=o=>{const {id,...rest}=o;return rest;};
  const set=async(p,value)=>f.setDoc(doc(...p),omitId(value));
  return {demo:false,
    authState:(cb,{onPhase=()=>{},onError=()=>{}}={})=>{
      let ticket=0,active=true;
      onPhase('ログイン状態を確認しています','Google認証のセッションを確認しています。');
      const first=setTimeout(()=>{if(active){const err=new Error('Google認証の状態確認に時間がかかっています。');err.code='stage/timeout';onError(err,au.currentUser);}},20000);
      const unsubscribe=auth.onAuthStateChanged(au,async user=>{
        clearTimeout(first);const seq=++ticket;
        if(!active)return;
        if(!user){cb(null,false);return;}
        onPhase('管理者権限を確認しています','Firestoreのadminsコレクションを確認しています。');
        try{
          const snap=await withTimeout(f.getDocFromServer(doc('admins',user.uid)),'管理者権限の確認');
          if(active&&seq===ticket)cb(user,snap.exists()&&user.emailVerified===true);
        }catch(err){if(active&&seq===ticket)onError(err,user);}
      },err=>{clearTimeout(first);if(active)onError(err,au.currentUser);});
      return ()=>{active=false;clearTimeout(first);unsubscribe();};
    },
    signIn:()=>auth.signInWithPopup(au,new auth.GoogleAuthProvider()),signOut:()=>auth.signOut(au),
    listVenues:()=>readList('venues'),listEvents:()=>readList('concerts'),
    putVenue:v=>set(['venues',v.id],v),
    putEvent:async e=>{const vs=await withTimeout(f.getDocFromServer(doc('venues',e.venueId)),'会場情報の読み込み');const batch=f.writeBatch(db);batch.set(doc('concerts',e.id),omitId(e));batch.set(doc('publicForms',e.id),{artist:e.artist,title:e.title,venue:vs.data()?.name||'',dates:e.dates,open:e.formOpen});await batch.commit();},
    deleteEvent:id=>deleteConcertInBatches(id,{
      close:async id=>{
        const batch=f.writeBatch(db);
        batch.update(doc('concerts',id),{formOpen:false,deletionPending:true});
        batch.delete(doc('publicForms',id));await batch.commit();
      },
      nextResponses:async id=>(await f.getDocsFromServer(f.query(collection('concerts',id,'responses'),f.limit(400)))).docs.map(d=>d.id),
      removeResponses:async(id,ids)=>{
        const batch=f.writeBatch(db);for(const rid of ids)batch.delete(doc('concerts',id,'responses',rid));await batch.commit();
      },
      finish:async id=>{
        const batch=f.writeBatch(db);batch.delete(doc('publicForms',id));batch.delete(doc('concerts',id));await batch.commit();
      }
    }),
    putLayout:(id,overrides)=>f.updateDoc(doc('concerts',id),{overrides}),
    listResponses:id=>readList('concerts',id,'responses'),
    putResponses:async(id,rs)=>{for(let i=0;i<rs.length;i+=400){const batch=f.writeBatch(db);for(const r of rs.slice(i,i+400))batch.set(doc('concerts',id,'responses',r.id),{...omitId(r),createdAt:r.createdAt||Date.now()});await batch.commit();}},
    deleteResponse:(id,rid)=>f.deleteDoc(doc('concerts',id,'responses',rid)),
    getForm:async id=>{try{const d=await withTimeout(f.getDocFromServer(doc('publicForms',id)),'回答フォームの読み込み');return d.exists()?d.data():null;}catch(e){if(e.code==='permission-denied')return null;throw e;}},
    submit:(id,r)=>f.setDoc(doc('concerts',id,'responses',uid()),{...r,createdAt:f.serverTimestamp()})
  };
}
