import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { GeoPoint } from '../types';
import { config } from '../constants/config';
import { getErrorMessage } from '../utils/errors';

export interface UseLocationResult {
  currentCoords: GeoPoint | null;
  headingDegrees: number | null;
  permissionGranted: boolean;
  permissionStatus: 'checking' | 'needs-explanation' | 'denied' | 'granted';
  canAskAgain: boolean;
  error: string | null;
  isLoading: boolean;
  requestPermission: () => Promise<void>;
  refreshPermission: () => Promise<void>;
}

function toGeoPoint(position: Location.LocationObject): GeoPoint {
  return { latitude: position.coords.latitude, longitude: position.coords.longitude };
}

function validHeading(value: number | null): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 360 ? value : null;
}

export function useLocation(): UseLocationResult {
  const [currentCoords, setCurrentCoords] = useState<GeoPoint | null>(null);
  const [headingDegrees, setHeadingDegrees] = useState<number | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<UseLocationResult['permissionStatus']>('checking');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const mounted = useRef(true);
  const generation = useRef(0);

  const stopTracking = useCallback(() => {
    generation.current += 1;
    watcher.current?.remove();
    watcher.current = null;
  }, []);

  const beginTracking = useCallback(async () => {
    stopTracking();
    const token = generation.current;
    setPermissionStatus('granted');
    setError(null);
    setIsLoading(true);
    try {
      const initial = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!mounted.current || token !== generation.current) return;
      setCurrentCoords(toGeoPoint(initial));
      setHeadingDegrees(validHeading(initial.coords.heading));
      const subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: config.locationThrottleMeters },
        position => {
          if (mounted.current && token === generation.current) { setCurrentCoords(toGeoPoint(position)); setHeadingDegrees(validHeading(position.coords.heading)); }
        },
        caught => {
          if (mounted.current && token === generation.current) setError(getErrorMessage(caught, 'Could not update your location.'));
        },
      );
      if (!mounted.current || token !== generation.current) subscription.remove();
      else watcher.current = subscription;
    } catch (caught) {
      if (mounted.current && token === generation.current) setError(getErrorMessage(caught, 'Could not read your location. Check that device location is enabled.'));
    } finally {
      if (mounted.current && token === generation.current) setIsLoading(false);
    }
  }, [stopTracking]);

  const applyPermission = useCallback(async (permission: Location.PermissionResponse) => {
    if (!mounted.current) return;
    setCanAskAgain(permission.canAskAgain);
    if (permission.granted) {
      await beginTracking();
    } else {
      stopTracking();
      setCurrentCoords(null);
      setHeadingDegrees(null);
      setPermissionStatus(permission.status === 'undetermined' ? 'needs-explanation' : 'denied');
      setIsLoading(false);
    }
  }, [beginTracking, stopTracking]);

  const refreshPermission = useCallback(async () => {
    setIsLoading(true);
    try {
      await applyPermission(await Location.getForegroundPermissionsAsync());
    } catch (caught) {
      if (mounted.current) {
        setError(getErrorMessage(caught, 'Could not check location permission.'));
        setIsLoading(false);
      }
    }
  }, [applyPermission]);

  const requestPermission = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await applyPermission(await Location.requestForegroundPermissionsAsync());
    } catch (caught) {
      if (mounted.current) {
        setError(getErrorMessage(caught, 'Could not request location permission.'));
        setIsLoading(false);
      }
    }
  }, [applyPermission]);

  useEffect(() => {
    mounted.current = true;
    void refreshPermission();
    return () => {
      mounted.current = false;
      stopTracking();
    };
  }, [refreshPermission, stopTracking]);

  return {
    currentCoords,
    headingDegrees,
    permissionGranted: permissionStatus === 'granted',
    permissionStatus,
    canAskAgain,
    error,
    isLoading,
    requestPermission,
    refreshPermission,
  };
}
