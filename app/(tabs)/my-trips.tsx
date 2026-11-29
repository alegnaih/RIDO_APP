// app/(tabs)/my-trips.tsx
import React, { useEffect, useState, useRef } from 'react';
import { Linking } from 'react-native';
import * as Location from 'expo-location';
import { LocationPermissionModal } from '../../src/components/ui/LocationPermissionModal';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, SectionList, Modal, ScrollView } from 'react-native';
import Swipeable, {type SwipeableMethods,} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRouter } from 'expo-router';
import { useMemberTrips } from '../../src/hooks/useMemberTrips';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CustomNotice } from '../../src/components/ui/CustomNotice';
import { useAuth } from '../../src/hooks/useAuth';
import { Trip } from '../../src/types/trips';
import { Colors } from '../../src/theme/colors';
import { getTrustedTime, isTimeSynced } from '../../src/utils/time';
import { deleteTrip } from '../../src/services/tripService';
import { JoinTripModal } from '../../src/components/trip/JoinTripModal';

type TripFilter = 'All' | 'Ongoing' | 'Upcoming' | 'Completed' | 'Cancelled';
const TRIP_FILTERS: TripFilter[] = ['All', 'Ongoing', 'Upcoming', 'Completed', 'Cancelled'];

interface TripSection {
  title: string;
  data: Trip[];
}

export default function MyTripsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [showVerifyNotice, setShowVerifyNotice] = useState(false);
  const [showTripActions, setShowTripActions] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [sections, setSections] = useState<TripSection[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<TripFilter>('All');
  const [isSyncReady, setIsSyncReady] = useState(isTimeSynced());

  const [tripToDelete, setTripToDelete] = useState<Trip | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const swipeableRefs = useRef<
    Record<string, React.RefObject<SwipeableMethods | null>>
  >({});

  const getSwipeableRef = (tripId: string) => {
    if (!swipeableRefs.current[tripId]) {
      swipeableRefs.current[tripId] =
        React.createRef<SwipeableMethods>();
    }

    return swipeableRefs.current[tripId];
  };

  const handleSwipeOpen = (tripId: string) => {
    Object.entries(swipeableRefs.current).forEach(([id, swipeableRef]) => {
      if (id !== tripId) {
        swipeableRef.current?.close();
      }
    });
};

  useEffect(() => {
    if (isSyncReady) return;
    const interval = setInterval(() => {
      if (isTimeSynced()) {
        setIsSyncReady(true);
        clearInterval(interval);
      }
    }, 500);
    return () => clearInterval(interval);
  }, [isSyncReady]);

  const { trips: memberTrips, loading: tripsLoading, error: tripsError } = useMemberTrips(
    isSyncReady ? user?.uid : undefined
  );

  useEffect(() => {
    const ongoing: Trip[] = [];
    const upcoming: Trip[] = [];
    const completed: Trip[] = [];
    const cancelled: Trip[] = [];
    const now = getTrustedTime();

    for (const trip of memberTrips) {
      const tripDate = trip.scheduledAt?.toDate()?.getTime() || 0;
      const durationSecs = trip.routeLegDurations?.reduce((a, b) => a + b, 0) || 0;
      const endTime = tripDate + durationSecs * 1000;
      if (trip.status === 'active') ongoing.push(trip);
      else if (trip.status === 'cancelled') cancelled.push(trip);
      else if (trip.status === 'completed') completed.push(trip);
      else if (trip.status === 'planned') {
        if (now >= endTime) completed.push(trip);
        else if (now >= tripDate) ongoing.push(trip);
        else upcoming.push(trip);
      }
    }

    const time = (t: Trip) => t.scheduledAt?.toDate()?.getTime() || 0;
    ongoing.sort((a, b) => time(a) - time(b));
    upcoming.sort((a, b) => time(a) - time(b));
    completed.sort((a, b) => time(b) - time(a));
    cancelled.sort((a, b) => time(b) - time(a));
    const next: TripSection[] = [];
    if (ongoing.length) next.push({ title: 'Ongoing', data: ongoing });
    if (upcoming.length) next.push({ title: 'Upcoming', data: upcoming });
    if (completed.length) next.push({ title: 'Completed', data: completed });
    if (cancelled.length) next.push({ title: 'Cancelled', data: cancelled });
    setSections(next);
  }, [memberTrips]);

  useEffect(() => {
    if (tripsError) console.error('Error fetching member trips:', tripsError);
  }, [tripsError]);

  const handleDeleteConfirm = async () => {
    if (!tripToDelete) return;
    setIsDeleting(true);
    try {
      await deleteTrip(tripToDelete.id);
      setTripToDelete(null);
      router.push({
        pathname: '/trip-deleted',
        params: { title: tripToDelete.title }
      });
    } catch (error) {
      console.error("Failed to delete trip", error);
      setIsDeleting(false);
    }
  };


  const handleCreateTrip = async () => {
    if (!user?.phone) {
      setShowVerifyNotice(true);
      return;
    }

    try {
      const permission =
        await Location.getForegroundPermissionsAsync();

      if (permission.granted) {
        router.push('/create-trip');
        return;
      }

      setCanAskAgain(permission.canAskAgain);
      setShowLocationModal(true);
    } catch (error) {
      console.error(
        'Failed to check location permission:',
        error
      );

      // Do not navigate until permission is verified.
      setCanAskAgain(true);
      setShowLocationModal(true);
    }
  };

  const handleAllowLocation = async () => {
    if (locationLoading) return;

    setLocationLoading(true);

    try {
      const existing =
        await Location.getForegroundPermissionsAsync();

      if (existing.granted) {
        setShowLocationModal(false);
        router.push('/create-trip');
        return;
      }

      if (!existing.canAskAgain) {
        setShowLocationModal(false);
        await Linking.openSettings();
        return;
      }

      // Close the RIDO modal before Android's prompt.
      setShowLocationModal(false);

      const result =
        await Location.requestForegroundPermissionsAsync();

      setCanAskAgain(result.canAskAgain);

      if (result.granted) {
        router.push('/create-trip');
      }
      // If denied, remain on My Trips.
      // The user can try Create Trip again later.
    } catch (error) {
      console.error(
        'Failed to request location permission:',
        error
      );
    } finally {
      setLocationLoading(false);
    }
  };

  if (tripsLoading || !isSyncReady) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.darkGreen} />
      </View>
    );
  }

  const visibleSections = selectedFilter === 'All'
    ? sections
    : sections.filter(section => section.title === selectedFilter);
  const isEmpty = visibleSections.length === 0;

  return (
    <View style={styles.container}>
      <SectionList
        sections={visibleSections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        stickySectionHeadersEnabled={false}
        
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <Text style={styles.headerTitle}>My Trips</Text>
              <TouchableOpacity style={styles.addBtn} onPress={() => setShowTripActions(true)}>
                <Feather name="plus" size={20} color="#FFF" />
              </TouchableOpacity>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
              style={styles.filterScroll}
              accessibilityLabel="Filter trips by status"
            >
              {TRIP_FILTERS.map(filter => {
                const selected = selectedFilter === filter;
                return (
                  <TouchableOpacity
                    key={filter}
                    onPress={() => setSelectedFilter(filter)}
                    style={[styles.filterPill, selected && styles.filterPillSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.filterText, selected && styles.filterTextSelected]}>
                      {filter.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        }

        ListEmptyComponent={
          isEmpty ? (
            <View style={styles.emptyState}>
              <Feather name="map" size={48} color="#CCC" />
              <Text style={styles.emptyText}>{selectedFilter === 'All' ? 'No trips yet' : `No ${selectedFilter.toLowerCase()} trips`}</Text>
              <Text style={styles.emptySub}>{selectedFilter === 'All' ? 'Create a trip to start riding with your convoy.' : 'Trips in this category will appear here.'}</Text>
              {selectedFilter === 'All' && (
                <TouchableOpacity style={styles.createBtn} onPress={handleCreateTrip}>
                  <Text style={styles.createBtnText}>Create Trip</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null
        }

        renderSectionHeader={({ section: { title } }) => (
          <Text style={styles.sectionHeader}>{title}</Text>
        )}

        renderItem={({ item: trip }) => {
          const startDate = trip.scheduledAt?.toDate() || new Date();
          const dateStr = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
          const isLeader = trip.createdBy === user?.uid;
          
          const canDelete = isLeader && trip.status === 'planned' && startDate.getTime() > getTrustedTime();

          // ✅ Calculate End Time to know if it's truly ongoing
          const durationSecs = trip.routeLegDurations?.reduce((a: number, b: number) => a + b, 0) || 0;
          const endTime = startDate.getTime() + (durationSecs * 1000);
          const now = getTrustedTime();
          
          // ✅ It is only Ongoing if it has started AND hasn't ended yet
          const isOngoing = now >= startDate.getTime() && now < endTime && trip.status !== 'completed' && trip.status !== 'cancelled';


          const tripCard = (
            <TouchableOpacity
              style={[
                styles.tripCard,
                canDelete && styles.swipeTripCard,
              ]}
              onPress={() => router.push(`/trip/${trip.id}`)}
              activeOpacity={0.8}>

              <View style={styles.cardHeader}>
                <Text style={styles.tripTitle}>{trip.title}</Text>
                <Text style={styles.codeText}>#{trip.shareCode}</Text>
              </View>
              
              <View style={styles.cardDetails}>
                <Text style={styles.detailText}>
                  <Feather name="calendar" size={12} /> {dateStr} at {trip.startTime}
                </Text>
                <Text style={styles.detailText}>
                  <Feather name="users" size={12} /> {trip.memberCount || 1} Members
                </Text>
              </View>
              
              <View style={styles.cardFooter}>
                 <View style={[styles.roleBadge, isLeader && styles.roleBadgeLeader]}>
                  <Text style={styles.roleText}>{isLeader ? 'LEADER' : 'MEMBER'}</Text>
              </View>

                <View style={styles.rightActions}>
                  {/* ✅ Uses the new isOngoing variable */}
                  {isOngoing && (
                    <View style={styles.activeBadge}>
                      <View style={styles.activeDot} />
                      <Text style={styles.activeText}>Ongoing</Text>
                    </View>
                  )}
                  

                  <Feather name="chevron-right" size={20} color="#999" />
                </View>
              </View>
          </TouchableOpacity>
        );

        if (!canDelete) {
          return tripCard;
        }

        return (
          <Swipeable
            ref={getSwipeableRef(trip.id)}
            friction={2}
            rightThreshold={40}
            overshootRight={false}
            containerStyle={styles.swipeableContainer}
            onSwipeableWillOpen={() => handleSwipeOpen(trip.id)}
            renderRightActions={() => (
              <TouchableOpacity
                style={styles.swipeDeleteAction}
                activeOpacity={0.8}
                onPress={() => {
                  swipeableRefs.current[trip.id]?.current?.close();
                  setTripToDelete(trip);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Delete trip ${trip.title}`}
              >
                <Feather name="trash-2" size={22} color="#FFF" />
                <Text style={styles.swipeDeleteText}>Delete</Text>
              </TouchableOpacity>
            )}
          >
            {tripCard}
          </Swipeable>
        );
        }}

      />

      {/* Two actions appear first when the + button is tapped. */}
      <Modal
        visible={showTripActions}
        transparent
        animationType="fade"
        onRequestClose={() => setShowTripActions(false)}
      >
        <View style={styles.tripActionsOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setShowTripActions(false)}
            accessibilityLabel="Close trip actions"
          />
          <View style={styles.tripActionsStack}>
            <TouchableOpacity
              style={[styles.tripActionPill, styles.tripActionCreate]}
              activeOpacity={0.85}
              onPress={() => {
                setShowTripActions(false);
                void handleCreateTrip();
              }}
            >
              <Text style={styles.tripActionCreateText}>CREATE A TRIP</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tripActionPill, styles.tripActionJoin]}
              activeOpacity={0.85}
              onPress={() => {
                setShowTripActions(false);
                setShowJoinModal(true);
              }}
            >
              <Text style={styles.tripActionJoinText}>JOIN A TRIP</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <JoinTripModal
        visible={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        onSuccess={(tripId) => {
          setShowJoinModal(false);
          router.push(`/trip/${tripId}`);
        }}
      />

      <CustomNotice
            isVisible={showVerifyNotice}
            onClose={() => setShowVerifyNotice(false)}
            title="Notice"
            message="Please verify your phone number first before proceeding."
            buttonText="Verify Now"
            onButtonPress={() => {
              setShowVerifyNotice(false);
              router.push('/(tabs)/profile');
            }}
          />
      <LocationPermissionModal visible={showLocationModal} canAskAgain={canAskAgain}
            loading={locationLoading} onAllow={() => { void handleAllowLocation(); }} 
            onNotNow={() => { setShowLocationModal(false);}}/>

      <Modal visible={!!tripToDelete} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <MaterialCommunityIcons name="delete-outline" size={40} color={Colors.darkGreen} style={{ marginBottom: 12 }} />
            
            <Text style={styles.modalTitle}>Are you sure you want to delete and cancel this trip?</Text>
            <Text style={styles.modalSubtitle}>
              You cannot recover this, and all members will be notified that you have cancelled this trip.
            </Text>

            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalCancelBtn} 
                onPress={() => setTripToDelete(null)}
                disabled={isDeleting}
              >
                <Text style={styles.modalCancelText}>No</Text>
              </TouchableOpacity>
              
              <TouchableOpacity 
                style={styles.modalDeleteBtn} 
                onPress={handleDeleteConfirm}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <ActivityIndicator color="#FFF" size="small" />
                ) : (
                  <Text style={styles.modalDeleteText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.offWhite,
  },
  content: {
    padding: 20,
    paddingBottom: 120,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.black,
  },
  addBtn: {
    backgroundColor: Colors.greenBtn,
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterScroll: { marginBottom: 12 },
  filterRow: { gap: 8, paddingVertical: 4, paddingRight: 12 },
  filterPill: {
    backgroundColor: '#E7E7E7',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillSelected: { backgroundColor: Colors.darkGreen },
  filterText: { color: Colors.black, fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: '#FFFFFF' },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 16,
    marginBottom: 12,
  },
  emptyState: {
    alignItems: 'center',
    marginTop: 60,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#333',
    marginTop: 16,
  },
  emptySub: {
    fontSize: 14,
    color: '#888',
    marginTop: 8,
    textAlign: 'center',
    paddingHorizontal: 40,
    lineHeight: 20,
  },
  createBtn: {
    backgroundColor: Colors.greenBtn,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 24,
    marginTop: 24,
  },
  createBtnText: {
    color: '#FFF',
    fontWeight: '700',
    fontSize: 16,
  },
  tripCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EAEAEA',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  tripTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.black,
    flex: 1,
  },
  codeText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.greenBtn,
    backgroundColor: Colors.greenBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  cardDetails: {
    gap: 6,
    marginBottom: 16,
  },
  detailText: {
    fontSize: 13,
    color: Colors.muted,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
    paddingTop: 12,
  },
  roleBadge: {
    backgroundColor: Colors.lightGreen,
    color:Colors.black,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  roleBadgeLeader: {
    backgroundColor: Colors.greenBtn,
  },
  roleText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFF',
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F0EA',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 12,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.greenBtn,
    marginRight: 6,
  },
  activeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.greenBtn,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deleteBtn: {
    opacity: 0.5,
    marginRight: 10,
  },
  tripActionsOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.49)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tripActionsStack: {
    width: '100%',
    alignItems: 'center',
    gap: 14,
  },
  tripActionPill: {
    width: 224,
    minHeight: 78,
    borderRadius: 48,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  tripActionCreate: {
    backgroundColor: Colors.offWhite,
    borderColor: Colors.darkGreen,
  },
  tripActionJoin: {
    backgroundColor: Colors.darkGreen,
    borderColor: Colors.offWhite,
  },
  tripActionCreateText: {
    color: Colors.darkGreen,
    fontSize: 20,
    fontWeight: '800',
  },
  tripActionJoinText: {
    color: Colors.offWhite,
    fontSize: 20,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '85%',
    backgroundColor: Colors.offWhite,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.black,
    textAlign: 'center',
    marginBottom: 12,
  },
  modalSubtitle: {
    fontSize: 14,
    color: Colors.muted,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.muted,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.black,
  },
  modalDeleteBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 20,
    backgroundColor: Colors.greenBtn,
    alignItems: 'center',
  },
  modalDeleteText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFF',
  },

swipeableContainer: {
  marginBottom: 12,
  borderRadius: 16,
},

swipeTripCard: {
  marginBottom: 0,
},

swipeDeleteAction: {
  width: 88,
  backgroundColor: Colors.errorRed,
  justifyContent: 'center',
  alignItems: 'center',
  gap: 6,
},

swipeDeleteText: {
  color: '#FFF',
  fontSize: 12,
  fontWeight: '700',
},

});