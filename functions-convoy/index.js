const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,Timestamp,FieldValue}=require('firebase-admin/firestore');
const {getDatabase}=require('firebase-admin/database');
const {onRequest}=require('firebase-functions/v2/https');
initializeApp({databaseURL:'https://rido-8cc3b-default-rtdb.asia-southeast1.firebasedatabase.app'});
const db=getFirestore(), rt=getDatabase();
const valid=s=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[.#$\[\]/\x00-\x1f\x7f]/.test(s);
const reject=(message,status=403)=>{throw Object.assign(new Error(message),{status});};
function distance(a,b){const rad=x=>x*Math.PI/180;const h=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));}
const eligible=(m,p)=>m.exists&&m.get('status')==='active'&&p.exists&&['active',undefined].includes(p.get('status'));
exports.convoyAction=onRequest({region:'asia-southeast1',maxInstances:10,timeoutSeconds:30},async(req,res)=>{
 try{
  if(req.method!=='POST')reject('POST required',405);
  const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];if(!token)reject('Authentication required',401);
  const {uid}=await getAuth().verifyIdToken(token,true).catch(()=>reject('Invalid session',401));
  const {tripId,action,checkpointId,targetId,expectedRequestedAt}=req.body||{};if(!valid(tripId))reject('Invalid trip',400);
  const trip=db.collection('trips').doc(tripId), member=id=>trip.collection('members').doc(id), profile=id=>db.collection('users').doc(id), request=trip.collection('leadershipRequests').doc('current');
  const evidence=action==='observe'?await rt.ref(`liveTrips/${tripId}`).once('value').then(s=>({location:s.child(`locations/${uid}`).val(),presence:s.child(`presence/${uid}`).val()})):null;
  const result=await db.runTransaction(async tx=>{
   const [t,m,p]=await Promise.all([tx.get(trip),tx.get(member(uid)),tx.get(profile(uid))]);
   if(!t.exists||t.get('status')!=='active'||!eligible(m,p))reject('Active membership required');
   const leader=t.get('leaderId'), isLeader=leader===uid&&m.get('role')==='leader', now=Date.now(), stamp=Timestamp.fromMillis(now), stops=t.get('stopovers')||[];
   if(action==='view'){
    const r=await tx.get(request);const roster=await tx.get(trip.collection('members').where('status','==','active').limit(100));
    const arrivals=await Promise.all(stops.map(async s=>({id:s.id,users:(await tx.get(trip.collection('checkpoints').doc(s.id).collection('arrivals'))).docs.map(d=>({userId:d.id,method:d.get('method'),arrivedAt:d.get('arrivedAt')?.toMillis()}))})));
    const data=r.data();return {arrivals,roster:roster.docs.map(d=>d.id),request:data?{...data,requestedAt:data.requestedAt.toMillis(),expiresAt:data.expiresAt.toMillis(),respondedAt:data.respondedAt?.toMillis()??null,status:data.status==='pending'&&data.expiresAt.toMillis()<=now?'expired':data.status}:null};
   }
   if(action==='observe'||action==='confirm'){
    if(!valid(checkpointId))reject('Invalid checkpoint',400);const stop=stops.find(s=>s.id===checkpointId);if(!stop)reject('Unknown checkpoint',400);
    const rider=action==='observe'?uid:targetId;if(!valid(rider))reject('Invalid rider',400);
    if(action==='confirm'&&!isLeader)reject('Leader required');
    const [rm,rp]=await Promise.all([tx.get(member(rider)),tx.get(profile(rider))]);if(!eligible(rm,rp))reject('Rider not eligible');
    const cp=trip.collection('checkpoints').doc(checkpointId), arrival=cp.collection('arrivals').doc(rider), dwell=cp.collection('observations').doc(rider);
    const [a,d]=await Promise.all([tx.get(arrival),tx.get(dwell)]);if(a.exists)return {arrived:true};
    if(action==='observe'){
     const l=evidence.location,pr=evidence.presence;
     const good=pr?.online===true&&pr?.sharing===true&&l?.userId===uid&&Number.isFinite(l.accuracyMeters)&&l.accuracyMeters>=0&&l.accuracyMeters<=50&&Number.isFinite(l.receivedAt)&&now-l.receivedAt>=0&&now-l.receivedAt<=20000&&Number.isFinite(l.capturedAt)&&now-l.capturedAt<=20000&&l.capturedAt<=now+10000&&Number.isFinite(l.latitude)&&Number.isFinite(l.longitude)&&distance(l,stop.location)<=100;
     if(!good){if(d.exists)tx.delete(dwell);return {arrived:false};}
     const old=d.data();if(!old||l.receivedAt-old.lastAt>20000||l.receivedAt<old.lastAt){tx.set(dwell,{firstAt:l.receivedAt,lastAt:l.receivedAt});return {arrived:false};}
     if(l.receivedAt-old.firstAt<10000){tx.set(dwell,{firstAt:old.firstAt,lastAt:l.receivedAt});return {arrived:false};}
     tx.create(arrival,{userId:rider,arrivedAt:Timestamp.fromMillis(l.capturedAt),accuracyMeters:l.accuracyMeters,method:'gps',confirmedBy:null,receivedAt:FieldValue.serverTimestamp()});
    }else tx.create(arrival,{userId:rider,arrivedAt:stamp,accuracyMeters:null,method:'manual',confirmedBy:uid,receivedAt:FieldValue.serverTimestamp()});
    if(d.exists)tx.delete(dwell);return {arrived:true};
   }
   const r=await tx.get(request), data=r.data(), pending=data?.status==='pending'&&data.expiresAt.toMillis()>now;
   if(action==='request'){
    if(!isLeader||!valid(targetId)||targetId===uid)reject('Invalid transfer');if(pending)reject('Request already pending',409);
    const [tm,tp]=await Promise.all([tx.get(member(targetId)),tx.get(profile(targetId))]);if(!eligible(tm,tp)||tm.get('role')!=='member')reject('Recipient not eligible');
    tx.set(request,{requestedBy:uid,requestedTo:targetId,status:'pending',requestedAt:stamp,expiresAt:Timestamp.fromMillis(now+120000),respondedAt:null});return {ok:true};
   }
   if(!['accept','decline','cancel'].includes(action))reject('Unknown action',400);
   if(!pending||data.requestedBy!==leader||data.requestedAt.toMillis()!==expectedRequestedAt)reject('Request unavailable or expired',409);
   if(action==='cancel'? !isLeader : data.requestedTo!==uid)reject('Not authorized');
   if(action==='accept'){
    const [lm,lp]=await Promise.all([tx.get(member(leader)),tx.get(profile(leader))]);if(!eligible(lm,lp)||lm.get('role')!=='leader'||m.get('role')!=='member')reject('Leadership changed');
    tx.update(trip,{leaderId:uid,updatedAt:FieldValue.serverTimestamp()});tx.update(member(leader),{role:'member'});tx.update(member(uid),{role:'leader'});
   }
   tx.update(request,{status:{accept:'accepted',decline:'declined',cancel:'cancelled'}[action],respondedAt:stamp});return {ok:true};
  });res.json(result);
 }catch(e){if(!e.status)console.error(e);res.status(e.status||500).json({error:e.status?e.message:'Convoy operation failed'});}
});
