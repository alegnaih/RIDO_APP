
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from '@react-native-firebase/firestore';

import { getFirebaseFirestore } from './firebase';
import {
  TERMS_VERSION,
  PRIVACY_VERSION,
} from '../constants/legal';

type LegalBatch = ReturnType<typeof writeBatch>;

export interface LegalAcknowledgmentStatus {
  termsAccepted: boolean;
  privacyAcknowledged: boolean;
  complete: boolean;
}

// Generates the document references for the
// currently required policy versions.
function getLegalReferences(uid: string) {
  const db = getFirebaseFirestore();

  return {
    db,
    termsRef: doc(
      db,
      'users',
      uid,
      'consents',
      `terms-${TERMS_VERSION}`
    ),
    privacyRef: doc(
      db,
      'users',
      uid,
      'consents',
      `privacy-${PRIVACY_VERSION}`
    ),
  };
}

// Reusable helper for the registration batch.
// This does NOT commit the batch.
export function addLegalAcknowledgmentsToBatch(
  batch: LegalBatch,
  uid: string
): void {
  const { termsRef, privacyRef } =
    getLegalReferences(uid);

  batch.set(termsRef, {
    userId: uid,
    type: 'terms_acceptance',
    version: TERMS_VERSION,
    accepted: true,
    recordedAt: serverTimestamp(),
  });

  batch.set(privacyRef, {
    userId: uid,
    type: 'privacy_notice_acknowledgment',
    version: PRIVACY_VERSION,
    acknowledged: true,
    recordedAt: serverTimestamp(),
  });
}

// Read the actual acknowledgment documents.
// Never rely only on an in-memory checkbox.
export async function getLegalAcknowledgmentStatus(
  uid: string
): Promise<LegalAcknowledgmentStatus> {
  const { termsRef, privacyRef } =
    getLegalReferences(uid);

  const [termsSnap, privacySnap] = await Promise.all([
    getDoc(termsRef),
    getDoc(privacyRef),
  ]);

  const termsData = termsSnap.exists()
    ? termsSnap.data()
    : null;

  const privacyData = privacySnap.exists()
    ? privacySnap.data()
    : null;

  const termsAccepted =
    termsData?.userId === uid &&
    termsData?.type === 'terms_acceptance' &&
    termsData?.version === TERMS_VERSION &&
    termsData?.accepted === true;

  const privacyAcknowledged =
    privacyData?.userId === uid &&
    privacyData?.type ===
      'privacy_notice_acknowledgment' &&
    privacyData?.version === PRIVACY_VERSION &&
    privacyData?.acknowledged === true;

  return {
    termsAccepted,
    privacyAcknowledged,
    complete: termsAccepted && privacyAcknowledged,
  };
}

// Called only AFTER a user explicitly accepts
// the currently required legal documents.
// Existing acknowledgments are not overwritten.
export async function recordRegistrationAcknowledgements(
  uid: string
): Promise<void> {
  if (!uid) {
    throw new Error('User UID is required.');
  }

  const status =
    await getLegalAcknowledgmentStatus(uid);

  if (status.complete) return;

  const { db, termsRef, privacyRef } =
    getLegalReferences(uid);

  const batch = writeBatch(db);

  if (!status.termsAccepted) {
    batch.set(termsRef, {
      userId: uid,
      type: 'terms_acceptance',
      version: TERMS_VERSION,
      accepted: true,
      recordedAt: serverTimestamp(),
    });
  }

  if (!status.privacyAcknowledged) {
    batch.set(privacyRef, {
      userId: uid,
      type: 'privacy_notice_acknowledgment',
      version: PRIVACY_VERSION,
      acknowledged: true,
      recordedAt: serverTimestamp(),
    });
  }

  await batch.commit();
}
