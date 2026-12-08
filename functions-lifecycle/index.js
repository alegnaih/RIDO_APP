const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = require('firebase-admin/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
initializeApp();
const db = getFirestore();

exports.activateDueTrips = onSchedule({ schedule: 'every 1 minutes', region: 'asia-southeast1', timeZone: 'Asia/Manila', timeoutSeconds: 120, maxInstances: 1 }, async () => {
  const cutoff = Timestamp.now();
  const base = db.collection('trips').where('status', '==', 'planned').where('scheduledAt', '<=', cutoff).orderBy('scheduledAt');
  let cursor;
  let failures = 0;
  // Bounded scan; the next scheduled invocation handles remaining trips.
  for (let page = 0; page < 10; page++) {
    const batch = await (cursor ? base.startAfter(cursor) : base).limit(50).get();
    if (batch.empty) break;
    for (const candidate of batch.docs) {
      try {
        await db.runTransaction(async tx => {
          const snap = await tx.get(candidate.ref);
          const trip = snap.data();
          if (!trip || trip.status !== 'planned' || !(trip.scheduledAt instanceof Timestamp) || trip.scheduledAt.toMillis() > cutoff.toMillis() || trip.startedAt || trip.endedAt || !Number.isInteger(trip.memberCount) || trip.memberCount < 1 || typeof trip.leaderId !== 'string' || !trip.leaderId) return;
          const member = await tx.get(candidate.ref.collection('members').doc(trip.leaderId));
          const profile = await tx.get(db.collection('users').doc(trip.leaderId));
          if (!member.exists || member.get('userId') !== trip.leaderId || member.get('role') !== 'leader' || member.get('status') !== 'active' || !profile.exists || profile.get('status') === 'suspended') return;
          tx.update(candidate.ref, { status: 'active', startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        });
      } catch (error) { failures++; logger.error('Trip activation failed', { tripId: candidate.id, error: String(error) }); }
    }
    cursor = batch.docs[batch.docs.length - 1];
    if (batch.size < 50) break;
  }
  if (failures) throw new Error(`${failures} trip activation transactions failed`);
});
