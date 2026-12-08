
import React, { useEffect, useState } from 'react';
import { doc, getFirestore, onSnapshot } from '@react-native-firebase/firestore';
import { useAuth } from '../../../src/hooks/useAuth';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../../src/theme/colors';

export default function SharedLiveMapScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { user } = useAuth();
  const [access, setAccess] = useState<'checking' | 'allowed' | 'denied'>('checking');
  useEffect(() => {
    setAccess('checking');
    if (!id || !user?.uid) { setAccess('denied'); return; }
    const db = getFirestore();
    let tripActive: boolean | undefined;
    let memberActive: boolean | undefined;
    let failed = false;
    const publish = () => {
      setAccess(failed || tripActive === false || memberActive === false ? 'denied' :
        tripActive && memberActive ? 'allowed' : 'checking');
    };
    const fail = () => { failed = true; publish(); };
    const stopTrip = onSnapshot(doc(db, 'trips', id), snap => {
      tripActive = snap.exists() && snap.data()?.status === 'active'; publish();
    }, fail);
    const stopMember = onSnapshot(doc(db, 'trips', id, 'members', user.uid), snap => {
      memberActive = snap.exists() && snap.data()?.status === 'active' && snap.data()?.userId === user.uid; publish();
    }, fail);
    return () => { stopTrip(); stopMember(); };
  }, [id, user?.uid]);

  if (access !== 'allowed') return (
    <View style={styles.container}>
      <Text style={styles.title}>{access === 'checking' ? 'Checking trip access…' : 'Live session unavailable'}</Text>
      <Text style={styles.subtitle}>Only active members of an active trip can access this screen.</Text>
      <TouchableOpacity style={styles.backButton} onPress={() => router.replace(`/trip/${id}`)}>
        <Text style={styles.backText}>Back to Trip Details</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.container}>
      <Feather
        name="map"
        size={64}
        color={Colors.darkGreen}
      />

      <Text style={styles.title}>
        Shared Live Map Route
      </Text>

      <Text style={styles.subtitle}>
        Real-time convoy tracking and shared rider
        locations are currently under development.
      </Text>

      <TouchableOpacity
        style={styles.backButton}
        onPress={() => router.back()}
      >
        <Text style={styles.backText}>
          Back to Trip Details
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.offWhite,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.black,
    marginTop: 20,
    marginBottom: 12,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 23,
    color: Colors.muted,
    textAlign: 'center',
    marginBottom: 30,
  },
  backButton: {
    backgroundColor: Colors.darkGreen,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  backText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '600',
  },
});
