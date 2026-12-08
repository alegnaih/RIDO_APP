
import { collection, getDoc, getFirestore, serverTimestamp, Timestamp, updateDoc, doc,
  query, where, getDocs, runTransaction, collectionGroup,} from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import {Trip, LocationPoint, Stopover,} from '../types/trips';
import { generateShareCode } from '../utils/shareCode';
import { getTrustedDate } from '../utils/time';
import { TRIP_LIMITS, MAX_TRIP_NAME_LENGTH, MAX_TRIP_DESCRIPTION_LENGTH,} from '../constants/tripLimits';

const db = getFirestore();
const tripsRef = collection(db, 'trips');

const SIX_HOURS_MS =
  TRIP_LIMITS.SCHEDULE_CLASH_HOURS * 60 * 60 * 1000;

// ==========================================
// TYPES
// ==========================================

export interface CreateTripPayload {
  title: string;
  scheduledAt: Date | null;
  startTime?: string;
  meetingPoint: LocationPoint;
  endPoint: LocationPoint;
  stopovers: Omit<Stopover, 'id'>[];
  strayThreshold: number;
  description?: string | null;
  routeGeometry?: any | null;
  totalDistance?: string | null;
  routeLegDistances?: string[] | null;
  routeLegDurations?: number[] | null;
}

// ==========================================
// VALIDATION HELPERS
// ==========================================

function validateStopovers(
  stopovers: unknown
): void {
  if (!Array.isArray(stopovers)) {
    throw new Error('Invalid stopover data.');
  }

  if (
    stopovers.length > TRIP_LIMITS.MAX_STOPOVERS
  ) {
    throw new Error(
      `A trip can only have a maximum of ${TRIP_LIMITS.MAX_STOPOVERS} stopovers.`
    );
  }
}

function validateTripText(
  title: string,
  description: string
): void {
  if (
    !title.trim() ||
    title.trim().length > MAX_TRIP_NAME_LENGTH
  ) {
    throw new Error(
      `Trip name must contain 1–${MAX_TRIP_NAME_LENGTH} characters.`
    );
  }

  if (
    description.trim().length >
    MAX_TRIP_DESCRIPTION_LENGTH
  ) {
    throw new Error(
      `Trip description cannot exceed ${MAX_TRIP_DESCRIPTION_LENGTH} characters.`
    );
  }
}

function validateTripUpdates(
  updates: Record<string, any>
): void {
  // Prevent accidental modification of
  // membership, ownership, and system fields.
  const allowedFields = new Set([
    'title',
    'description',
    'scheduledAt',
    'startTime',
    'meetingPoint',
    'startPoint',
    'endPoint',
    'stopovers',
    'strayThreshold',
    'routeGeometry',
    'routeLegDistances',
    'routeLegDurations',
    'totalDistance',
    'inviteLink',
  ]);

  const invalidFields = Object.keys(updates).filter(
    (field) => !allowedFields.has(field)
  );

  if (invalidFields.length > 0) {
    throw new Error(
      `Unsupported trip update fields: ${invalidFields.join(', ')}`
    );
  }

  if ('stopovers' in updates) {
    validateStopovers(updates.stopovers);
  }

  if ('title' in updates) {
    if (typeof updates.title !== 'string') {
      throw new Error('Invalid trip name.');
    }

    if (
      !updates.title.trim() ||
      updates.title.trim().length >
        MAX_TRIP_NAME_LENGTH
    ) {
      throw new Error('Invalid trip name length.');
    }
  }

  if ('description' in updates) {
    if (typeof updates.description !== 'string') {
      throw new Error('Invalid trip description.');
    }

    if (
      updates.description.trim().length >
      MAX_TRIP_DESCRIPTION_LENGTH
    ) {
      throw new Error(
        'Trip description exceeds the maximum length.'
      );
    }
  }
}

// ==========================================
// CREATE TRIP
// ==========================================

export async function createTrip(
  payload: CreateTripPayload
): Promise<Trip> {
  const user = getAuth().currentUser;

  if (!user) {
    throw new Error('User not authenticated.');
  }

  validateTripText(
    payload.title,
    payload.description || ''
  );

  validateStopovers(payload.stopovers);

  if (!payload.meetingPoint || !payload.endPoint) {
    throw new Error(
      'Meeting point and destination are required.'
    );
  }

  if (
    !payload.scheduledAt ||
    payload.scheduledAt.getTime() <=
      getTrustedDate().getTime()
  ) {
    throw new Error(
      'Please select a valid future departure date.'
    );
  }

  const shareCode = generateShareCode();

  // Generate the document reference before writing.
  const tripRef = doc(tripsRef);

  const inviteLink =
    `https://rido.app/join/${shareCode}`;

  const stopovers: Stopover[] =
    payload.stopovers.map((stopover, index) => ({
      id: `${Date.now()}-${index}`,
      name: stopover.name,
      location: stopover.location,
      order: index,
      isFromSearch:
        stopover.isFromSearch ?? false,
    }));

  // Create trip and leader membership atomically.
  await runTransaction(db, async (transaction) => {
    transaction.set(tripRef, {
    shareCode,

    title: payload.title.trim(),
    description:
      (payload.description || '').trim(),

    createdBy: user.uid,
    leaderId: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),

    status: 'planned',

    scheduledAt: Timestamp.fromDate(payload.scheduledAt!),

    startTime: payload.startTime || null,

    meetingPoint: payload.meetingPoint,
    startPoint: payload.meetingPoint,
    endPoint: payload.endPoint,

    stopovers,

    memberCount: 1,

    maxMembers: TRIP_LIMITS.MAX_MEMBERS,

    isPublic: true,

    strayThreshold:
      payload.strayThreshold || 50,

    routeGeometry: payload.routeGeometry
      ? typeof payload.routeGeometry === 'string'
        ? payload.routeGeometry
        : JSON.stringify(payload.routeGeometry)
      : null,

    totalDistance:
      payload.totalDistance || null,

    routeLegDistances:
      payload.routeLegDistances || [],

    routeLegDurations:
      payload.routeLegDurations || [],

    inviteLink,
    });

    transaction.set(doc(db, 'trips', tripRef.id, 'members', user.uid), {
      userId: user.uid,
      role: 'leader',
      status: 'active',
      joinedAt: serverTimestamp(),
    });
  });

  const snapshot = await getDoc(tripRef);

  return {
    id: snapshot.id,
    ...snapshot.data(),
  } as Trip;
}

// ==========================================
// UPDATE TRIP
// ==========================================

export async function updateTrip(
  tripId: string,
  updates: Record<string, any>
): Promise<void> {
  validateTripUpdates(updates);

  // Match createTrip(): store GeoJSON as a string, not nested arrays.
  const normalizedUpdates = { ...updates };
  if ('routeGeometry' in normalizedUpdates) {
    const geometry = normalizedUpdates.routeGeometry;
    normalizedUpdates.routeGeometry = geometry == null
      ? null
      : typeof geometry === 'string'
        ? geometry
        : JSON.stringify(geometry);
  }

  await updateDoc(
    doc(db, 'trips', tripId),
    {
      ...normalizedUpdates,
      updatedAt: serverTimestamp(),
    }
  );
}

// ==========================================
// JOIN TRIP BY CODE
// ==========================================

export async function joinTripByCode(
  shareCode: string
): Promise<Trip> {
  const user = getAuth().currentUser;

  if (!user) {
    throw new Error(
      'You must be logged in to join a trip.'
    );
  }

  const normalizedCode =
    shareCode.trim().toUpperCase();

  if (!normalizedCode) {
    throw new Error(
      'Please enter a valid trip code.'
    );
  }

  const tripQuery = query(
    tripsRef,
    where('shareCode', '==', normalizedCode)
  );

  const snapshot = await getDocs(tripQuery);

  if (snapshot.empty) {
    throw new Error(
      'Invalid trip code. Please check and try again.'
    );
  }

  const tripDoc = snapshot.docs[0];

  const tripRef = doc(
    db,
    'trips',
    tripDoc.id
  );

  // Check active memberships across all trips (requires a collection-group index).
  const initialTrip = tripDoc.data() as Trip;
  if (initialTrip.scheduledAt) {
    const memberships = await getDocs(query(
      collectionGroup(db, 'members'),
      where('userId', '==', user.uid),
      where('status', '==', 'active')
    ));
    const candidateTime = initialTrip.scheduledAt.toDate().getTime();
    for (const membership of memberships.docs) {
      const otherTripRef = membership.ref.parent.parent;
      if (!otherTripRef || otherTripRef.id === tripDoc.id) continue;
      const otherSnapshot = await getDoc(otherTripRef);
      if (!otherSnapshot.exists()) continue;
      const other = otherSnapshot.data() as Trip;
      if (other.status === 'completed' || other.status === 'cancelled' || !other.scheduledAt) continue;
      if (Math.abs(candidateTime - other.scheduledAt.toDate().getTime()) < SIX_HOURS_MS) {
        throw new Error('SCHEDULE_CLASH');
      }
    }
  }

  // ========================================
  // ATOMIC MEMBERSHIP UPDATE
  // ========================================

  return runTransaction(
    db,
    async (transaction) => {
      const memberRef = doc(db, 'trips', tripDoc.id, 'members', user.uid);
      const tripSnapshot = await transaction.get(tripRef);
      const existingMemberSnapshot = await transaction.get(memberRef);

      if (!tripSnapshot.exists()) {
        throw new Error(
          'This trip no longer exists.'
        );
      }

      const tripData =
        tripSnapshot.data() as Trip;

       if (existingMemberSnapshot.exists() && existingMemberSnapshot.data()?.status === 'active') {
         throw new Error('You are already a member of this trip.');
       }

      if (
        tripData.status !== 'planned'
      ) {
        throw new Error(
          'This trip is no longer accepting members.'
        );
      }

      // ====================================
      // JOIN CUTOFF
      // ====================================

      if (tripData.scheduledAt) {
        const scheduledDate =
          tripData.scheduledAt.toDate();

        const diffMins =
          (
            scheduledDate.getTime() -
            getTrustedDate().getTime()
          ) / 60000;

        if (diffMins <= 0) {
          throw new Error(
            'Unfortunately, the trip has already ended.'
          );
        }

        if (
          diffMins <=
          TRIP_LIMITS.JOIN_CUTOFF_MINUTES
        ) {
          throw new Error(
            `Joining closes ${TRIP_LIMITS.JOIN_CUTOFF_MINUTES} minutes before departure.`
          );
        }
      }

      // ====================================
      // MEMBER LIMIT
      // ====================================

      // Existing trips may still have
      // maxMembers: 150.
      // Never allow more than 100.
      const configuredMax =
        typeof tripData.maxMembers === 'number'
          ? tripData.maxMembers
          : TRIP_LIMITS.MAX_MEMBERS;

      const maxMembers = Math.min(
        configuredMax,
        TRIP_LIMITS.MAX_MEMBERS
      );

      if (tripData.memberCount >= maxMembers) {
        throw new Error(
          'This trip is already full.'
        );
      }

       const newCount = tripData.memberCount + 1;
       transaction.update(tripRef, {
         memberCount: newCount,
         updatedAt: serverTimestamp(),
       });

      if (existingMemberSnapshot.exists()) {
        if (existingMemberSnapshot.data()?.status !== 'left') {
          throw new Error('Membership already active.');
        }
        transaction.update(memberRef, { status: 'active', rejoinedAt: serverTimestamp() });
      } else {
        transaction.set(memberRef, {
          userId: user.uid, role: 'member', status: 'active', joinedAt: serverTimestamp(),
        });
      }

      return {
        ...tripData,
        id: tripDoc.id,
        memberCount: newCount,
      };
    }
  );
}

// ==========================================
// CANCEL TRIP (soft delete)
// ==========================================
export async function cancelTrip(tripId: string): Promise<void> {
  const user = getAuth().currentUser;
  if (!user) throw new Error('You must be logged in to cancel a trip.');
  const tripRef = doc(db, 'trips', tripId);
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(tripRef);
    if (!snap.exists()) throw new Error('Trip not found.');
    const trip = snap.data() as Trip;
    if (trip.leaderId !== user.uid) throw new Error('Only the leader can cancel this trip.');
    if (trip.status !== 'planned') throw new Error('Only planned trips can be cancelled.');
    transaction.update(tripRef, {
      status: 'cancelled', cancelledBy: user.uid,
      cancelledAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  });
}

// Backward-compatible name for existing Delete Trip buttons.
export async function deleteTrip(tripId: string): Promise<void> {
  return cancelTrip(tripId);
}

// ==========================================
// LEAVE TRIP (soft leave, preserve membership)
// ==========================================
export async function leaveTrip(tripId: string, userId: string): Promise<void> {
  const user = getAuth().currentUser;
  if (!user || user.uid !== userId) {
    throw new Error('You can only leave a trip using your own account.');
  }
  const tripRef = doc(db, 'trips', tripId);
  const memberRef = doc(db, 'trips', tripId, 'members', userId);
  await runTransaction(db, async (transaction) => {
    const tripSnap = await transaction.get(tripRef);
    const memberSnap = await transaction.get(memberRef);
    if (!tripSnap.exists()) throw new Error('Trip not found.');
    const trip = tripSnap.data() as Trip;
    if (trip.status !== 'planned') throw new Error('You cannot leave a trip that is not planned.');
    if (trip.leaderId === userId) throw new Error('Transfer leadership before leaving.');
     if (!memberSnap.exists() || memberSnap.data()?.status !== 'active') {
       throw new Error('You are no longer an active member.');
     }
     if (trip.memberCount < 2) throw new Error('Invalid member count.');
     transaction.update(tripRef, {
       memberCount: trip.memberCount - 1,
       updatedAt: serverTimestamp(),
     });
    transaction.update(memberRef, { status: 'left', leftAt: serverTimestamp() });
  });
}

// ==========================================
// TRANSFER LEADERSHIP: synchronize both roles
// ==========================================

export async function transferLeadership(
  tripId: string,
  newLeaderId: string,
  _newLeaderName: string // Kept for existing screen compatibility.
): Promise<void> {
  const authUser = getAuth().currentUser;
  if (!authUser) throw new Error('You must be logged in to transfer leadership.');

  const tripRef = doc(db, 'trips', tripId);
  const oldLeaderRef = doc(db, 'trips', tripId, 'members', authUser.uid);
  const newLeaderRef = doc(db, 'trips', tripId, 'members', newLeaderId);

  await runTransaction(db, async (transaction) => {
    const tripSnapshot = await transaction.get(tripRef);
    const oldLeaderSnapshot = await transaction.get(oldLeaderRef);
    const newLeaderSnapshot = await transaction.get(newLeaderRef);
    if (!tripSnapshot.exists()) throw new Error('Trip not found.');
    const tripData = tripSnapshot.data() as Trip;
    if (tripData.leaderId !== authUser.uid) {
      throw new Error('Only the current leader can transfer leadership.');
    }
    if (newLeaderId === authUser.uid) throw new Error('Select another member as the new leader.');
    if (!oldLeaderSnapshot.exists() || !newLeaderSnapshot.exists()) {
      throw new Error('This trip needs membership migration before transferring leadership.');
    }
    if (tripData.status !== 'planned') throw new Error('Leadership transfer is unavailable.');
    if (oldLeaderSnapshot.data()?.role !== 'leader' ||
        oldLeaderSnapshot.data()?.status !== 'active' ||
        newLeaderSnapshot.data()?.role !== 'member' ||
        newLeaderSnapshot.data()?.status !== 'active') {
      throw new Error('Membership roles are inconsistent. Please contact an administrator.');
    }

    transaction.update(tripRef, {
      leaderId: newLeaderId,
      updatedAt: serverTimestamp(),
    });
    transaction.update(oldLeaderRef, { role: 'member' });
    transaction.update(newLeaderRef, { role: 'leader' });
  });
}

// Lifecycle transitions are online transactions; Firestore rules enforce the same invariants.
async function transitionTrip(tripId: string, action: 'start' | 'end'): Promise<void> {
  const user = getAuth().currentUser;
  if (!user) throw new Error('Sign in before managing a trip.');
  const tripRef = doc(db, 'trips', tripId);
  const memberRef = doc(db, 'trips', tripId, 'members', user.uid);
  await runTransaction(db, async transaction => {
    const tripSnap = await transaction.get(tripRef);
    const memberSnap = await transaction.get(memberRef);
    if (!tripSnap.exists()) throw new Error('Trip not found.');
    const trip = tripSnap.data() as Trip;
    const member = memberSnap.data();
    if (trip.leaderId !== user.uid || member?.userId !== user.uid ||
        member?.role !== 'leader' || member?.status !== 'active') {
      throw new Error('Only the active convoy leader can perform this action.');
    }
    if (action === 'start') {
      if (trip.status !== 'planned' || trip.memberCount < 1 || trip.startedAt || trip.endedAt) {
        throw new Error('This trip cannot be started.');
      }
      transaction.update(tripRef, { status: 'active', startedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      if (trip.status !== 'active' || !trip.startedAt || trip.endedAt) {
        throw new Error('Only a started, active trip can be ended.');
      }
      transaction.update(tripRef, { status: 'completed', endedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
  });
}
export function startTrip(tripId: string): Promise<void> { return transitionTrip(tripId, 'start'); }
export function endTrip(tripId: string): Promise<void> { return transitionTrip(tripId, 'end'); }
