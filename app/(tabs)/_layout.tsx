import { Redirect, Tabs, useRouter, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../src/theme/colors';
import { useAuth } from '../../src/hooks/useAuth';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import { getLegalAcknowledgmentStatus } from '../../src/api/legal';
import { getFirebaseAuth } from '../../src/api/firebase';
import { useRegistrationFlowStore } from '../../src/store/useRegistrationFlowStore';

import { useMemberTrips } from '../../src/hooks/useMemberTrips';

type LegalStatus = 'checking' | 'approved' | 'missing' | 'error';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const { isLoading, isAuthenticated, user } = useAuth();
  const phase = useRegistrationFlowStore((state) => state.phase);
  const [legalStatus, setLegalStatus] = useState<LegalStatus>('checking');
  const [retryCount, setRetryCount] = useState(0);
  const { trips, error } = useMemberTrips(legalStatus === 'approved' && phase === 'idle' ? user?.uid : undefined);
  const activeTrips = error ? [] : trips.filter(trip => trip.status === 'active');

  useEffect(() => {
    let cancelled = false;
    if (isLoading || !isAuthenticated || !user?.uid || phase !== 'idle') {
      setLegalStatus('checking');
      return () => { cancelled = true; };
    }

    setLegalStatus('checking');
    async function checkLegalAcknowledgments() {
      try {
        const uid = getFirebaseAuth().currentUser?.uid;
        if (!uid || uid !== user?.uid) {
          throw new Error('Authenticated user is not ready.');
        }
        const status = await getLegalAcknowledgmentStatus(uid);
        if (!cancelled) setLegalStatus(status.complete ? 'approved' : 'missing');
      } catch (error) {
        if (!cancelled) {
          console.error('[RIDO LEGAL] Access check failed:', error);
          setLegalStatus('error');
        }
      }
    }
    checkLegalAcknowledgments();
    return () => { cancelled = true; };
  }, [isLoading, isAuthenticated, user?.uid, phase, retryCount]);

  if (isLoading) return null;
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;
  // Never let the tab guard interrupt account creation or phone verification.
  if (phase !== 'idle' || legalStatus === 'checking') return null;
  if (legalStatus === 'missing') return <Redirect href="/(auth)/legal-consent" />;
  if (legalStatus === 'error') {
    return (
      <View style={legalStyles.errorContainer}>
        <Text style={legalStyles.errorText}>
          Unable to verify your legal acknowledgments. Please check your connection.
        </Text>
        <TouchableOpacity onPress={() => setRetryCount((count) => count + 1)}>
          <Text style={legalStyles.retryText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <Tabs screenOptions={() => ({
      headerShown: false,
      tabBarActiveTintColor: Colors.white,
      tabBarInactiveTintColor: Colors.lightGreen,
      tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginBottom: 6 },
      tabBarStyle: {
        position: 'absolute', bottom: insets.bottom + 16,
        left: 24, right: 24, height: 65, borderRadius: 32,
        backgroundColor: Colors.darkGreen, elevation: 8,
        shadowColor: Colors.black, shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15, shadowRadius: 8, borderTopWidth: 0,
        paddingBottom: 0, paddingTop: 8,
      },
    })}>
      <Tabs.Screen name="map" options={{ title: 'Map', tabBarIcon: ({ color }) => <FontAwesome5 name="map-marked" size={22} color={color} /> }} />
      <Tabs.Screen name="my-trips" options={{ title: 'My Trips', tabBarIcon: ({ color }) => <FontAwesome5 name="calendar" size={22} color={color} /> }} />
      <Tabs.Screen name="weather" options={{ title: 'Weather', tabBarIcon: ({ color }) => <FontAwesome5 name="cloud-sun" size={22} color={color} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color }) => <FontAwesome5 name="user-alt" size={22} color={color} /> }} />
    </Tabs>
    {pathname === '/my-trips' && activeTrips.length > 0 && (
      <TouchableOpacity accessibilityRole="button" style={[legalStyles.convoyButton, { bottom: insets.bottom + 90 }]}
        onPress={() => activeTrips.length === 1 ? router.push(`/trip/${activeTrips[0].id}/live`) : router.push('/(tabs)/my-trips')}>
        <Text style={legalStyles.convoyText}>Enter Convoy{activeTrips.length > 1 ? ` (${activeTrips.length})` : ''}</Text>
        <Text numberOfLines={1} style={legalStyles.convoySubtitle}>{activeTrips.length === 1 ? `${activeTrips[0].title} • Convoy ongoing` : 'Choose an ongoing trip in My Trips'}</Text>
      </TouchableOpacity>
    )}
    </View>
  );
}

const legalStyles = StyleSheet.create({
  convoyButton: { position: 'absolute', left: 24, right: 24, backgroundColor: Colors.darkGreen, padding: 12, borderRadius: 18, elevation: 10, zIndex: 10 },
  convoyText: { color: Colors.white, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  convoySubtitle: { color: Colors.white, fontSize: 12, textAlign: 'center' },
  errorContainer: { flex: 1, backgroundColor: Colors.offWhite, justifyContent: 'center', alignItems: 'center', padding: 24 },
  errorText: { color: Colors.black, fontSize: 15, textAlign: 'center', marginBottom: 20 },
  retryText: { color: Colors.darkGreen, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
});
