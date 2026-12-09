import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { configureBackgroundTracking, setConvoyReceiver } from '../services/backgroundConvoyTask';
import * as Location from 'expo-location';
import { createConvoySession } from '../services/liveLocationService';
import type { LiveLocationMap, RiderPresenceMap, ConvoyTrackingStatus } from '../types/liveLocation';

// enabled must reflect explicit sharing consent, active trip, membership and screen focus.
export function useConvoyTracking(tripId: string, userId: string, enabled: boolean, backgroundEnabled = false) {
  const [locations, setLocations] = useState<LiveLocationMap>({});
  const [presence, setPresence] = useState<RiderPresenceMap>({});
  const [status, setStatus] = useState<ConvoyTrackingStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    setLocations({}); setPresence({}); setError(null);
    if (!enabled || (!foreground && !backgroundEnabled) || !tripId || !userId) { setStatus('idle'); return; }
    let disposed = false, failed = false;
    let session: ReturnType<typeof createConvoySession> | undefined;
    let watcher: Location.LocationSubscription | undefined;
    const stop = () => { setConvoyReceiver(); void configureBackgroundTracking(false).catch(() => {}); watcher?.remove(); watcher = undefined; session?.stop(); };
    void (async () => {
      setStatus('requestingPermission');
      const permission = await Location.getForegroundPermissionsAsync();
      if (disposed) return;
      if (!permission.granted) throw new Error('Foreground location permission is required.');
      session = createConvoySession(tripId, userId, {
        locations: v => { if (!disposed) setLocations(v); },
        presence: v => { if (!disposed) setPresence(v); },
        status: v => { if (!disposed) setStatus(v); },
        error: v => { if (!disposed) { failed = true; setConvoyReceiver(); void configureBackgroundTracking(false).catch(() => {}); setError(v); setStatus('error'); watcher?.remove(); watcher = undefined; } },
      });
      if (backgroundEnabled && Platform.OS === 'android') {
        const bg = await Location.getBackgroundPermissionsAsync();
        if (disposed || failed) return;
        if (!bg.granted) throw new Error('Background location permission is required.');
        setConvoyReceiver(p => { if (!disposed && !failed) void session?.publish({ ...p.coords, timestamp: p.timestamp }); });
        await configureBackgroundTracking(true);
        if (disposed || failed) { void configureBackgroundTracking(false).catch(() => {}); }
        return;
      }
      const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 0 }, p => {
        if (!disposed) void session?.publish({ ...p.coords, timestamp: p.timestamp });
      }, message => { if (!disposed) { stop(); setError(message); setStatus('error'); } });
      if (disposed || failed) sub.remove(); else watcher = sub;
    })().catch(e => { if (!disposed) { stop(); setError(String(e)); setStatus('error'); } });
    return () => { disposed = true; stop(); };
  }, [tripId, userId, enabled, backgroundEnabled, backgroundEnabled ? true : foreground]);
  return { locations: enabled && (foreground || backgroundEnabled) ? locations : {}, presence: enabled && (foreground || backgroundEnabled) ? presence : {}, status, error };
}
