const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getDatabase } = require('firebase-admin/database');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
initializeApp({ databaseURL: process.env.FIREBASE_DATABASE_EMULATOR_HOST ? 'http://'+process.env.FIREBASE_DATABASE_EMULATOR_HOST+'?ns=demo-rido-default-rtdb' : 'https://rido-8cc3b-default-rtdb.asia-southeast1.firebasedatabase.app' });
const db = getFirestore();
const rt = getDatabase();
const region = 'asia-southeast1';
const LEASE = 600000;
const validKey = s => typeof s === 'string' && s.length > 0 && !/[.#$\[\]/\x00-\x1f\x7f]/.test(s);
async function syncTrip(id) {
  if (!validKey(id)) throw new Error('Invalid trip ID');
  const ref = db.collection('trips').doc(id);
  const mirror = await db.runTransaction(async tx => {
    const trip = await tx.get(ref);
    const readAt = Math.floor(trip.readTime.toMillis());
    const status = trip.exists && ['planned','active','completed','cancelled'].includes(trip.get('status')) ? trip.get('status') : 'cancelled';
    const leaderId = validKey(trip.get('leaderId')) ? trip.get('leaderId') : '';
    const result = { status, leaderId, sourceReadAt: readAt, expiresAt: 0, members: {} };
    if (status !== 'active') return result;
    const roster = await tx.get(ref.collection('members').where('status','==','active').limit(101));
    if (roster.size > 100) throw new Error('Roster exceeds limit');
    const candidates = roster.docs.filter(m => validKey(m.id) && m.get('userId') === m.id && ['leader','member','sweeper'].includes(m.get('role')));
    const profiles = candidates.length ? await tx.getAll(...candidates.map(m => db.collection('users').doc(m.id))) : [];
    candidates.forEach((m,i) => {
      const profile = profiles[i];
      if (profile.exists && ['active',undefined].includes(profile.get('status'))) {
        Object.defineProperty(result.members,m.id,{value:{role:m.get('role'),status:'active'},enumerable:true});
      }
    });
    result.expiresAt = readAt + LEASE;
    return result;
  }, {readOnly:true});
  await rt.ref(`tripAccess/${id}`).transaction(current => {
    if (current && typeof current.sourceReadAt === 'number' && current.sourceReadAt >= mirror.sourceReadAt) return;
    return mirror;
  });
}
async function syncMany(ids) {
  let failed = 0;
  for (let i=0;i<ids.length;i+=5) {
    const batch=ids.slice(i,i+5);
    const results=await Promise.allSettled(batch.map(syncTrip));
    results.forEach((r,j)=>{if(r.status==='rejected'){failed++;logger.error('Authorization sync failed',{tripId:batch[j],error:String(r.reason)});}});
  }
  if(failed) throw new Error(`${failed} authorization sync failures`);
}
const opts = {region,retry:true};
exports.syncTripAuthorization = onDocumentWritten({...opts,document:'trips/{tripId}'}, async e => {
  const before=e.data?.before, after=e.data?.after;
  if(before?.exists && after?.exists && before.get('status')===after.get('status') && before.get('leaderId')===after.get('leaderId')) return;
  await syncTrip(e.params.tripId);
});
exports.syncMemberAuthorization = onDocumentWritten({...opts,document:'trips/{tripId}/members/{userId}'}, async e => {
  const b=e.data?.before,a=e.data?.after;
  if(b?.exists && a?.exists && ['status','role','userId'].every(k=>b.get(k)===a.get(k))) return;
  await syncTrip(e.params.tripId);
});
exports.syncAccountAuthorization = onDocumentWritten({...opts,document:'users/{userId}'}, async e => {
  const b=e.data?.before,a=e.data?.after;
  if(b?.exists && a?.exists && b.get('status')===a.get('status')) return;
  const members=await db.collectionGroup('members').where('userId','==',e.params.userId).where('status','==','active').get();
  await syncMany([...new Set(members.docs.filter(m=>m.ref.parent.parent?.parent.path==='trips').map(m=>m.ref.parent.parent.id))]);
});
exports.reconcileTripAuthorization = onSchedule({region,schedule:'every 5 minutes',timeZone:'Asia/Manila',timeoutSeconds:240,maxInstances:1},async()=>{
  const [active,mirrored]=await Promise.all([db.collection('trips').where('status','==','active').get(),rt.ref('tripAccess').orderByChild('status').equalTo('active').get()]);
  const ids=new Set(active.docs.map(d=>d.id));
  mirrored.forEach(s=>{ids.add(s.key);});
  await syncMany([...ids]);
});
