
import React, {useCallback,useEffect, useRef, useState,} from 'react';
import {  View,StyleSheet,Text, TouchableOpacity, Linking, AppState, Modal, ActivityIndicator,} from 'react-native';
import { LocationPermissionModal } from '../../src/components/ui/LocationPermissionModal';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocation } from '../../src/hooks/useLocation';
import { RoadButton } from '../../src/components/ui/RoadButton';
import { UpcomingRidesCard } from '../../src/components/trip/UpcomingRidesCard';
import { AIAssistantButton } from '../../src/components/assistant/AIAssistantButton';
import { FleetMapView, FleetMapViewRef,} from '../../src/components/map/FleetMapView';
import { Colors } from '../../src/theme/colors';
import { useMemberTrips } from '../../src/hooks/useMemberTrips';
import { useAuth } from '../../src/hooks/useAuth';
import { JoinTripModal } from '../../src/components/trip/JoinTripModal';
import { CustomNotice } from '../../src/components/ui/CustomNotice';

export default function MapScreen() {
  const {
    currentCoords,
    permissionStatus,
    canAskAgain,
    error: locationError,
    isLoading: locationLoading,
    requestPermission,
    refreshPermission,
    permissionGranted,
  } = useLocation();

  const { user } = useAuth();
  const { trips, error: tripError } = useMemberTrips(user?.uid);
  const activeTrips = tripError ? [] : trips.filter(t => t.status === 'active');
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const mapRef = useRef<FleetMapViewRef>(null);

  const [liveLocation, setLiveLocation] = useState<
    [number, number] | null
  >(null);

  const [showVerifyNotice, setShowVerifyNotice] =
    useState(false);

  const [isJoinModalOpen, setIsJoinModalOpen] =
    useState(false);

  const [showLocationModal, setShowLocationModal] =
    useState(false);

  // Prevent repeated automatic prompts during this
  // MapScreen instance. The user can still request
  // permission later using the location button.
  const hasShownLocationPrompt = useRef(false);

  const permissionMissing =
    permissionStatus === 'needs-explanation' ||
    permissionStatus === 'denied';

  // Refresh permission whenever the Map screen is focused.
  useFocusEffect(
    useCallback(() => {
      void refreshPermission();

      const subscription = AppState.addEventListener(
        'change',
        (state) => {
          if (state === 'active') {
            void refreshPermission();
          }
        }
      );

      return () => subscription.remove();
    }, [refreshPermission])
  );

  // Show the RIDO explanation once when permission
  // status is known and location access is missing.
  useEffect(() => {
    if (
      !locationLoading &&
      permissionMissing &&
      !hasShownLocationPrompt.current
    ) {
      hasShownLocationPrompt.current = true;
      setShowLocationModal(true);
    }
  }, [locationLoading, permissionMissing]);

  // Close the explanation if access becomes granted.
  useEffect(() => {
    if (permissionGranted) {
      setShowLocationModal(false);
    }
  }, [permissionGranted]);

  const handleAllowLocation = async () => {
    if (locationLoading) return;

    if (!canAskAgain) {
      setShowLocationModal(false);

      try {
        await Linking.openSettings();
      } catch (error) {
        console.warn(
          'Unable to open device settings:',
          error
        );
      }

      return;
    }

    // Dismiss the RIDO modal before displaying
    // Android's native permission prompt.
    setShowLocationModal(false);

    try {
      await requestPermission();
    } catch (error) {
      console.warn(
        'Unable to request location permission:',
        error
      );
    }
  };

  const handleNotNow = () => {
    setShowLocationModal(false);
  };

  const handleCreateTrip = () => {
    if (!user?.phone) {
      setShowVerifyNotice(true);
      return;
    }

    if (!permissionGranted) {
    setShowLocationModal(true);
    return;
    }
    router.push('/create-trip');
  };

  const handleJoinTrip = () => {
    if (!user?.phone) {
      setShowVerifyNotice(true);
      return;
    }

    setIsJoinModalOpen(true);
  };

  const handleRecenter = () => {
    if (liveLocation && mapRef.current) {
      mapRef.current.recenter(liveLocation);
      return;
    }

    // If location is unavailable, allow the user
    // to open the explanation again manually.
    if (!permissionGranted) {
      setShowLocationModal(true);
    }
  };

  return (
    <View style={styles.container}>
      {/* Existing Mapbox map */}
      <FleetMapView
        style={styles.map}
        ref={mapRef}
        currentCoords={currentCoords}
        permissionGranted={permissionGranted}
        onUserLocationUpdate={setLiveLocation}
      />

      {/* Upcoming rides */}
      <View
        style={[
          styles.topOverlay,
          { top: insets.top + 10 },
        ]}
      >
        <UpcomingRidesCard />
        {activeTrips.length > 0 && (
          <TouchableOpacity accessibilityRole="button" style={styles.convoyCard}
            onPress={() => activeTrips.length === 1 ? router.push(`/trip/${activeTrips[0].id}/live`) : router.push('/(tabs)/my-trips')}>
            <Text style={styles.convoyTitle}>Enter Convoy{activeTrips.length > 1 ? ` (${activeTrips.length})` : ''}</Text>
            <Text numberOfLines={1} style={styles.convoySubtitle}>{activeTrips.length === 1 ? `${activeTrips[0].title} • Convoy ongoing` : 'Choose an ongoing trip in My Trips'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Existing AI assistant */}
      <AIAssistantButton
        userLocation={currentCoords}
      />

      {/* Location error message */}
      {locationError &&
        permissionStatus === 'granted' && (
          <View
            style={[
              styles.locationError,
              { top: insets.top + 110 },
            ]}
          >
            <Text style={styles.permissionDescription}>
              {locationError}
            </Text>

            <TouchableOpacity
              onPress={() => {
                void refreshPermission();
              }}
            >
              <Text style={styles.permissionActionText}>
                Retry
              </Text>
            </TouchableOpacity>
          </View>
        )}

      {/* Recenter button */}
      <TouchableOpacity
        style={[
          styles.recenterButton,
          { bottom: 280 },
        ]}
        onPress={handleRecenter}
        accessibilityRole="button"
        accessibilityLabel={
          permissionGranted
            ? 'Recenter map'
            : 'Enable location'
        }
      >
        <Feather
          name="crosshair"
          size={24}
          color={
            permissionGranted
              ? Colors.darkGreen
              : Colors.muted
          }
        />
      </TouchableOpacity>

      {/* Existing trip buttons */}
      <View style={styles.bottomOverlay}>
        <RoadButton
          title="Create Trip"
          onPress={handleCreateTrip}
          style={styles.actionButton}
        />

        <RoadButton
          title="Join Trip"
          onPress={handleJoinTrip}
          style={styles.actionButton}
        />
      </View>

      {/* Existing join trip modal */}
      <JoinTripModal
        visible={isJoinModalOpen}
        onClose={() => setIsJoinModalOpen(false)}
        onSuccess={(tripId) => {
          setIsJoinModalOpen(false);
          router.push(`/trip/${tripId}`);
        }}
      />

      {/* Existing phone verification notice */}
      <CustomNotice
        isVisible={showVerifyNotice}
        onClose={() => setShowVerifyNotice(false)}
        message="Please verify your phone number first before proceeding."
        buttonText="Verify Now"
        onButtonPress={() => {
          setShowVerifyNotice(false);
          router.push('/(tabs)/profile');
        }}
      />
      <LocationPermissionModal  visible={showLocationModal && !permissionGranted}
        canAskAgain={canAskAgain}
        loading={locationLoading}
        onAllow={() => {void handleAllowLocation();}}
        onNotNow={handleNotNow}/>   
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.lightSurface,
  },

  map: {
    ...StyleSheet.absoluteFillObject,
  },

  convoyCard: { marginTop: 8, backgroundColor: Colors.darkGreen, padding: 12, borderRadius: 18, elevation: 4 },
  convoyTitle: { color: Colors.white, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  convoySubtitle: { color: Colors.white, fontSize: 12, textAlign: 'center' },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    zIndex: 10,
  },

  recenterButton: {
    position: 'absolute',
    right: 16,
    width: 48,
    height: 48,
    backgroundColor: Colors.offWhite,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 20,
    elevation: 5,
    shadowColor: Colors.black,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },

  bottomOverlay: {
    position: 'absolute',
    bottom: 135,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 12,
    zIndex: 10,
  },

  actionButton: {
    flex: 1,
    minHeight: 56,
    color: Colors.darkGreen,
    backgroundColor: Colors.lightSurface,
    borderRadius: 50,
    borderWidth: 2,
    borderColor: Colors.darkGreen,
  },

  permissionDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.black,
  },

  permissionActionText: {
    color: Colors.darkGreen,
    fontWeight: '700',
    fontSize: 13,
  },

  locationError: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 25,
    backgroundColor: Colors.offWhite,
    padding: 16,
    borderRadius: 12,
    gap: 8,
  },

  // Centered modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },

  modalCard: {
    width: '100%',
    maxWidth: 350,
    backgroundColor: Colors.offWhite,
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    elevation: 12,
    shadowColor: Colors.black,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.2,
    shadowRadius: 12,
  },

  modalIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.lightSurface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },

  modalTitle: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.darkGreen,
    textAlign: 'center',
    marginBottom: 12,
  },

  modalDescription: {
    fontSize: 14,
    lineHeight: 22,
    color: Colors.black,
    textAlign: 'center',
    marginBottom: 24,
  },

  modalAllowButton: {
    width: '100%',
    minHeight: 48,
    backgroundColor: Colors.darkGreen,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
  },

  modalButtonDisabled: {
    opacity: 0.6,
  },

  modalAllowText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.white,
  },

  modalNotNowButton: {
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 24,
  },

  modalNotNowText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.darkGreen,
  },
});
