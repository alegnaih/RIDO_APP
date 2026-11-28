// src/hooks/useMemberTrips.ts
import { useEffect, useState } from 'react';
import { collectionGroup, doc, getFirestore, onSnapshot, query, where } from '@react-native-firebase/firestore';
import type { Trip } from '../types/trips';

type TripListener = { stop: () => void; initialized: boolean; trip: Trip | null };

/** Live trip documents for this user's active memberships. */
export function useMemberTrips(uid?: string) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    setTrips([]);
    setError(null);
    setLoading(Boolean(uid));
    if (!uid) return;

    const db = getFirestore();
    let disposed = false;
    let membershipInitialized = false;
    const listeners = new Map<string, TripListener>();

    const publish = () => {
      if (disposed) return;
      setTrips(Array.from(listeners.values())
        .map(entry => entry.trip)
        .filter((trip): trip is Trip => trip !== null));
      if (membershipInitialized && Array.from(listeners.values()).every(entry => entry.initialized)) {
        setLoading(false);
      }
    };

    const membershipQuery = query(
      collectionGroup(db, 'members'),
      where('userId', '==', uid),
      where('status', '==', 'active'),
    );

    const stopMemberships = onSnapshot(membershipQuery, snapshot => {
      if (disposed) return;
      membershipInitialized = true;
      const wanted = new Set<string>();
      snapshot.forEach(member => {
        const tripRef = member.ref.parent.parent;
        if (tripRef?.parent.id === 'trips') wanted.add(tripRef.id);
      });

      for (const [id, entry] of listeners) {
        if (!wanted.has(id)) {
          listeners.delete(id);
          entry.stop();
        }
      }

      for (const id of wanted) {
        if (listeners.has(id)) continue;
        // Register the entry *before* subscribing: the callback may run immediately.
        const entry: TripListener = { stop: () => {}, initialized: false, trip: null };
        listeners.set(id, entry);
        const stop = onSnapshot(doc(db, 'trips', id), snap => {
          if (disposed || listeners.get(id) !== entry) return;
          entry.initialized = true;
          entry.trip = snap.exists() ? ({ id: snap.id, ...snap.data() } as Trip) : null;
          publish();
        }, err => {
          if (disposed || listeners.get(id) !== entry) return;
          entry.initialized = true;
          setError(err);
          publish();
        });
        entry.stop = stop;
        if (listeners.get(id) !== entry) stop();
      }
      publish();
    }, err => {
      if (disposed) return;
      setError(err);
      setLoading(false);
    });

    return () => {
      disposed = true;
      stopMemberships();
      listeners.forEach(entry => entry.stop());
      listeners.clear();
    };
  }, [uid]);

  return { trips, loading, error };
}
