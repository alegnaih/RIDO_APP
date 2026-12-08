const {before, after, beforeEach, test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {initializeTestEnvironment, assertSucceeds, assertFails} = require('@firebase/rules-unit-testing');
const {doc, setDoc, updateDoc, getDoc, writeBatch, Timestamp, serverTimestamp} = require('firebase/firestore');
const projectId = 'demo-rido';
let env;
const past = Timestamp.fromMillis(Date.now()-3600000);
const future = Timestamp.fromMillis(Date.now()+86400000);
before(async()=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8085','Run through the dedicated emulator command only');
  env = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8085,rules:readFileSync(join(__dirname,'..','firestore.rules'),'utf8')}});
});
after(async()=>{if(env) await env.cleanup();});
beforeEach(async()=>{await env.clearFirestore();});
async function seed(status='planned', opts={}){
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  for(const uid of ['A','B','C']) await setDoc(doc(db,'users',uid),{uid,status:uid==='A'&&opts.suspended?'suspended':'active'});
  const trip={createdBy:'A',leaderId:opts.transferred?'B':'A',status,memberCount:opts.solo?1:2,maxMembers:100,stopovers:[],title:'Test convoy',scheduledAt:future,updatedAt:past};
  if(status==='active'||status==='completed') trip.startedAt=past;
  if(status==='completed') trip.endedAt=past;
  if(status==='cancelled'){trip.cancelledAt=past;trip.cancelledBy='A';}
  await setDoc(doc(db,'trips','test'),trip);
  if(!opts.missingLeader) await setDoc(doc(db,'trips/test/members/A'),{userId:'A',role:opts.transferred||opts.wrongRole?'member':'leader',status:opts.left?'left':'active',joinedAt:past});
  if(!opts.solo) await setDoc(doc(db,'trips/test/members/B'),{userId:'B',role:opts.transferred?'leader':'member',status:'active',joinedAt:past});
 });
}
const dbFor=uid=>uid?env.authenticatedContext(uid).firestore():env.unauthenticatedContext().firestore();
const ref=uid=>doc(dbFor(uid),'trips','test');
const start=(uid,extra={})=>updateDoc(ref(uid),{status:'active',startedAt:serverTimestamp(),updatedAt:serverTimestamp(),...extra});
const end=(uid,extra={})=>updateDoc(ref(uid),{status:'completed',endedAt:serverTimestamp(),updatedAt:serverTimestamp(),...extra});
async function deny(p){const e=await assertFails(p);assert.equal(e.code,'permission-denied');}
test('S01 leader starts planned trip (solo)',async()=>{await seed('planned',{solo:true});await assertSucceeds(start('A'));const d=(await getDoc(ref('A'))).data();assert.equal(d.status,'active');assert.ok(d.startedAt instanceof Timestamp);assert.equal(d.createdBy,'A');});
test('S02 rider cannot start',async()=>{await seed();await deny(start('B'));});
test('S03 nonmember cannot start',async()=>{await seed();await deny(start('C'));});
test('S04 unauthenticated cannot start',async()=>{await seed();await deny(start(null));});
test('S05 leader ends active trip',async()=>{await seed('active');await assertSucceeds(end('A'));const d=(await getDoc(ref('A'))).data();assert.equal(d.status,'completed');assert.ok(d.endedAt instanceof Timestamp);assert.ok(d.startedAt.isEqual(past));});
test('S06 rider cannot end',async()=>{await seed('active');await deny(end('B'));});
test('S07 former leader cannot end after transfer',async()=>{await seed('active',{transferred:true});await deny(end('A'));await assertSucceeds(end('B'));});
test('S08 completed cannot restart',async()=>{await seed('completed');await deny(start('A'));});
test('S09 cancelled cannot restart',async()=>{await seed('cancelled');await deny(start('A'));});
test('S10 planned cannot directly complete',async()=>{await seed();await deny(end('A'));});
test('S11 startedAt immutable',async()=>{await seed('active');await deny(updateDoc(ref('A'),{startedAt:serverTimestamp(),updatedAt:serverTimestamp()}));});
test('S12 endedAt immutable',async()=>{await seed('completed');await deny(updateDoc(ref('A'),{endedAt:serverTimestamp(),updatedAt:serverTimestamp()}));});
test('S13 creator immutable during start',async()=>{await seed();await deny(start('A',{createdBy:'B'}));});
test('S14 unrelated fields immutable during end',async()=>{await seed('active');await deny(end('A',{title:'Changed'}));});
test('S15 active trip rejects atomic join',async()=>{await seed('active');const db=dbFor('C');const batch=writeBatch(db);batch.update(doc(db,'trips/test'),{memberCount:3,updatedAt:serverTimestamp()});batch.set(doc(db,'trips/test/members/C'),{userId:'C',role:'member',status:'active',joinedAt:serverTimestamp()});await deny(batch.commit());});
test('S16 suspended leader cannot start',async()=>{await seed('planned',{suspended:true});await deny(start('A'));});
test('S17 fabricated lifecycle timestamps denied',async()=>{await seed();await deny(start('A',{startedAt:past}));await assertSucceeds(start('A'));await deny(end('A',{endedAt:future}));});
test('S18 invalid leader membership denied',async()=>{for(const opts of [{missingLeader:true},{wrongRole:true},{left:true}]){await env.clearFirestore();await seed('planned',opts);await deny(start('A'));}});
