
import { getApp, setReactNativeAsyncStorage } from '@react-native-firebase/app';
import { getAuth } from '@react-native-firebase/auth';
import { getFirestore } from '@react-native-firebase/firestore';
import { getDatabase } from '@react-native-firebase/database';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { config } from '../constants/config';

// Lets Firebase persist its own state through the same storage the app uses.
setReactNativeAsyncStorage(AsyncStorage);

/**
 * Auth instance for the default Firebase app.
 */
export function getFirebaseAuth() {
  return getAuth(getApp());
}

/**
 * Firestore instance for persistent application records.
 */
export function getFirebaseFirestore() {
  return getFirestore(getApp());
}

/**
 * Realtime Database instance for live convoy tracking.
 */
export function getFirebaseDatabase() {
  const databaseUrl = config.firebaseDatabaseUrl.trim();

  if (!databaseUrl.startsWith('https://')) {
    throw new Error(
      'Missing or invalid Firebase Realtime Database URL.'
    );
  }

  return getDatabase(getApp(), databaseUrl);
}
