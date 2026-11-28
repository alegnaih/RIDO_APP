
import {
  doc,
  serverTimestamp,
  writeBatch,
} from '@react-native-firebase/firestore';

import { getFirebaseFirestore } from './firebase';
import { RiderProfileUpdate } from './profile';
import {
  addLegalAcknowledgmentsToBatch,
} from './legal';

export async function saveInitialRegistration(
  uid: string,
  profile: RiderProfileUpdate
): Promise<void> {
  if (!uid) {
    throw new Error('Registration UID is required.');
  }

  const db = getFirebaseFirestore();
  const batch = writeBatch(db);

  const profileRef = doc(db, 'users', uid);

  // First write: Rider profile
  batch.set(profileRef, {
    uid,
    ...profile,
    createdAt: serverTimestamp(),
  });

  // Second and third writes:
  // Versioned legal acknowledgments
  addLegalAcknowledgmentsToBatch(batch, uid);

  // All three Firestore documents are committed
  // together, or none of them are committed.
  await batch.commit();
}
