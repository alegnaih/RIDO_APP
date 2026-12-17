import { ref, onValue, set, get, onDisconnect, serverTimestamp } from '@react-native-firebase/database';
import { getFirebaseDatabase, getFirebaseAuth } from '../api/firebase';
import { databasePaths } from '../constants/databasePaths';
import { createLiveLocationPayload, shouldBroadcastLocation, isValidCoordinate, type RawLocationInput } from '../utils/liveLocation';
import type { LiveLocationMap, RiderPresenceMap, LiveLocationPayload, ConvoyTrackingStatus } from '../types/liveLocation';

type Callbacks = { locations: (v: LiveLocationMap) => void; presence: (v: RiderPresenceMap) => void; status: (v: ConvoyTrackingStatus) => void; error: (v: string) => void };

// One foreground sharing session per device. Call only after explicit consent.
export function createConvoySession(tripId: string, userId: string, cb: Callbacks) {
  const db = getFirebaseDatabase();
  const own = ref(db, databasePaths.riderLocation(tripId, userId));
  const presence = ref(db, databasePaths.riderPresence(tripId, userId));
  const disconnect = onDisconnect(presence);
  let closed = false, connected = false, ready = false, busy = false, generation = 0;
  let streamUnsub: (() => void)[] = [];
  let offset = 0, sequence = 0, previous: LiveLocationPayload | null = null;
  const unsub: (() => void)[] = [];
  const authorizedUser = () => getFirebaseAuth().currentUser?.uid === userId;
  function stop() {
    if (closed) return;
    closed = true; ready = false; generation++;
    unsub.splice(0).forEach(fn => fn());
    streamUnsub.splice(0).forEach(fn => fn());
    cb.locations({}); cb.presence({}); cb.status('stopped');
    // Explicit session stop is queued if offline; it takes effect on reconnection.
    if (authorizedUser()) {
      void set(presence, { online: false, sharing: false, updatedAt: serverTimestamp() }).then(() => disconnect.cancel()).catch(() => {});
    }
  }
  function fail(error: unknown) {
    if (closed) return;
    stop(); cb.error(error instanceof Error ? error.message : String(error)); cb.status('error');
  }
  if (!authorizedUser()) { fail(new Error('Tracking account mismatch.')); return { stop, publish: async (_raw: RawLocationInput) => {} }; }
  cb.status('connecting');
  unsub.push(onValue(ref(db, databasePaths.serverTimeOffset), s => { if (typeof s.val() === 'number') offset = s.val(); }, fail));
  const locationRef = ref(db, databasePaths.locations(tripId));
  const presenceRef = ref(db, databasePaths.presence(tripId));
  unsub.push(onValue(ref(db, databasePaths.connectionStatus), s => {
    if (closed) return;
    connected = s.val() === true; ready = false;
    const token = ++generation;
    streamUnsub.splice(0).forEach(fn => fn());
    if (!connected) { cb.locations({}); cb.presence({}); cb.status('paused'); return; }
    cb.status('connecting');
    const current = () => !closed && connected && generation === token && authorizedUser();
    void (async () => {
    //  const snapshot = await get(own);
 //   console.log('[RIDO Tracking] 01 - Reading own location');
    const snapshot = await get(own);
   // console.log('[RIDO Tracking] 01 - Success');
      if (!current()) return;
      const last = snapshot.val();
      sequence = Math.max(sequence, Number.isSafeInteger(last?.sequenceNumber) ? last.sequenceNumber : 0);
      previous = null;
    //  await disconnect.update({ online: false, updatedAt: serverTimestamp() });
 //   console.log('[RIDO Tracking] 02 - Registering disconnect handler');

    await disconnect.set({
      online: false,
       sharing: true,
      updatedAt: serverTimestamp()
    });

   // console.log('[RIDO Tracking] 02 - Success');

      if (!current()) return;
     // await set(presence, { online: true, sharing: true, updatedAt: serverTimestamp() });
//    console.log('[RIDO Tracking] 03 - Setting online presence');

    await set(presence, {
      online: true,
      sharing: true,
      updatedAt: serverTimestamp()
    });

   // console.log('[RIDO Tracking] 03 - Success');

      if (!current()) return;
        streamUnsub.push(onValue(locationRef, s => {
    if (closed || !connected) return;
    const result: LiveLocationMap = {};
    s.forEach(child => {
      const v = child.val();
      if (v && child.key === v.userId && isValidCoordinate(v.latitude, v.longitude) && Number.isSafeInteger(v.capturedAt) && Number.isSafeInteger(v.receivedAt) && Number.isSafeInteger(v.sequenceNumber)) {
        result[v.userId] = { ...v, accuracyMeters: v.accuracyMeters ?? null, speedKph: v.speedKph ?? null, headingDegrees: v.headingDegrees ?? null };
      }
      return undefined;
    });
    cb.locations(result);
  }, fail));
  streamUnsub.push(onValue(presenceRef, s => { if (!closed && connected) cb.presence(s.val() ?? {}); }, fail));
      ready = true; cb.status('tracking');
    })().catch(e => { if (current()) fail(e); });
  }, fail));
  async function publish(raw: RawLocationInput) {
    if (closed || !connected || !ready || busy) return;
    if (!authorizedUser()) { stop(); return; }
    const now = Date.now() + offset;
    if (raw.timestamp < now - 20000 || raw.timestamp > now + 10000) return;
    const payload = createLiveLocationPayload(userId, raw, sequence + 1);
    if (!payload || !shouldBroadcastLocation(previous, payload)) return;
    busy = true;
    const token = generation;
    sequence = payload.sequenceNumber;
    try {
      // await set(own, { ...payload, receivedAt: serverTimestamp() });
      //console.log('[RIDO Tracking] 04 - Publishing location');

      await set(own, {
        ...payload,
        receivedAt: serverTimestamp()
      });

    //  console.log('[RIDO Tracking] 04 - Success');

      if (!closed && token === generation) previous = payload;
    } catch (e) { if (!closed && connected && token === generation) fail(e); }
    finally { busy = false; }
  }
  return { stop, publish };
}
