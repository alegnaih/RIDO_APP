import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import MapboxGL from '@rnmapbox/maps';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { Feather } from '@expo/vector-icons';
import { MapStyleSelector } from '../src/components/map/MapStyleSelector';
import { useMapStore, MAP_STYLES } from '../src/store/useMapStore';
import { getAlternativeDirections, RouteData } from '../src/services/directionService';
import { useTripDraftStore } from '../src/store/useTripDraftStore';
import { Colors } from '../src/theme/colors';

function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

export default function RouteSelectionScreen() {
  const router = useRouter();
  const draft = useTripDraftStore();
  const { styleIndex } = useMapStore();
  const sheetRef = useRef<BottomSheet>(null);
  const snapPoints = useMemo(() => ['19%', '45%', '78%'], []);
  const [routes, setRoutes] = useState<RouteData[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  const points = useMemo(() => [
    ...(draft.meetingPoint ? [draft.meetingPoint] : []),
    ...draft.stopovers,
    ...(draft.endPoint ? [draft.endPoint] : []),
  ], [draft.meetingPoint, draft.stopovers, draft.endPoint]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!draft.meetingPoint || !draft.endPoint) {
        setError('Please select the trip locations first.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const result = await getAlternativeDirections(points);
        if (cancelled) return;
        setRoutes(result);
        setSelected(0);
        if (!result.length) setError('No driving routes were found.');
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not load routes.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [points, retry]);

  const bounds = useMemo(() => {
    const coordinates = routes[selected]?.geometry?.geometry?.coordinates;
    const all: number[][] = Array.isArray(coordinates) && coordinates.length
      ? coordinates
      : points.map(p => [p.location.longitude, p.location.latitude]);
    if (!all.length) return undefined;
    const xs = all.map(p => p[0]);g
    const ys = all.map(p => p[1]);
    return {
      ne: [Math.max(...xs), Math.max(...ys)],
      sw: [Math.min(...xs), Math.min(...ys)],
      paddingTop: 85,
      paddingBottom: 190,
      paddingLeft: 45,
      paddingRight: 45,
    };
  }, [routes, selected, points]);

  function chooseRoute(index: number) {
    setSelected(index);
    sheetRef.current?.snapToIndex(1);
  }

  function continueWithRoute() {
    const route = routes[selected];
    if (!route) return;
    draft.setRouteData(route.geometry, route.legDistances, route.totalDistance, route.legDurations);
    draft.setSelectedRouteIndex(selected);
    router.push('/trip-confirm');
  }

  return (
    <View style={styles.page}>
      <MapboxGL.MapView
        style={StyleSheet.absoluteFillObject}
        styleURL={MAP_STYLES[styleIndex].url}
        logoEnabled={false}
        scaleBarEnabled={false}
        scrollEnabled
        zoomEnabled
        pitchEnabled
        rotateEnabled
      >
        {bounds && <MapboxGL.Camera bounds={bounds} animationDuration={550} />}
        {routes.map((route, index) => (
          <MapboxGL.ShapeSource
            key={`route-${index}`}
            id={`route-source-${index}`}
            shape={route.geometry}
            onPress={() => chooseRoute(index)}
            hitbox={{ width: 28, height: 28 }}
          >
            <MapboxGL.LineLayer
              id={`route-line-${index}`}
              style={{
                lineColor: index === selected ? '#16a34a' : '#8c9aa8',
                lineWidth: index === selected ? 7 : 5,
                lineOpacity: index === selected ? 1 : 0.8,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </MapboxGL.ShapeSource>
        ))}
        {points.map((point, index) => (
          <MapboxGL.PointAnnotation
            key={`waypoint-${index}`}
            id={`waypoint-${index}`}
            coordinate={[point.location.longitude, point.location.latitude]}
          >
            <View style={[styles.pin, { backgroundColor: index === 0 ? '#16a34a' : index === points.length - 1 ? '#dc2626' : '#f59e0b' }]} />
          </MapboxGL.PointAnnotation>
        ))}
      </MapboxGL.MapView>

      <View style={styles.topControls} pointerEvents="box-none">
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="Go back">
          <Feather name="arrow-left" size={23} color={Colors.black} />
        </TouchableOpacity>
        <View style={styles.titlePill}><Text style={styles.title}>Choose Your Route</Text></View>
      </View>
      <MapStyleSelector style={{ top: 112, right: 18, left: undefined }} />

      <BottomSheet
        ref={sheetRef}
        index={1}
        snapPoints={snapPoints}
        enablePanDownToClose={false}
        backgroundStyle={styles.sheetBackground}
        handleIndicatorStyle={styles.handle}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Available Routes</Text>
          <Text style={styles.sheetHint}>Swipe down to explore the map · Swipe up for routes</Text>
        </View>
        <BottomSheetScrollView contentContainerStyle={styles.options}>
          {loading ? (
            <View style={styles.feedback}><ActivityIndicator color={Colors.greenBtn} /><Text style={styles.helper}>Generating routes…</Text></View>
          ) : error ? (
            <View style={styles.feedback}>
              <Text style={styles.error}>{error}</Text>
              <TouchableOpacity onPress={() => setRetry(n => n + 1)} style={styles.retry}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity>
            </View>
          ) : (
            <>
              {routes.map((route, index) => (
                <TouchableOpacity
                  key={`option-${index}`}
                  style={[styles.option, selected === index && styles.optionSelected]}
                  onPress={() => chooseRoute(index)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected === index }}
                >
                  <View style={styles.optionRow}>
                    <Text style={styles.optionTitle}>{selected === index ? '◉' : '○'} {index === 0 ? 'Recommended Route' : `Alternative Route ${index + 1}`}</Text>
                    <View style={[styles.colorDot, { backgroundColor: selected === index ? '#16a34a' : '#8c9aa8' }]} />
                  </View>
                  <Text style={styles.metrics}>{route.totalDistance}  ·  {formatDuration(route.totalDuration)}</Text>
                </TouchableOpacity>
              ))}
              {routes.length === 1 && <Text style={styles.helper}>Mapbox returned one route. Alternatives are not guaranteed, particularly with stopovers.</Text>}
              <Text style={styles.helper}>Estimated driving routes are not motorcycle-specific. Check motorcycle restrictions before riding.</Text>
            </>
          )}
        </BottomSheetScrollView>
        <View style={styles.footer}>
          <TouchableOpacity style={[styles.continueButton, (!routes.length || loading) && styles.disabled]} disabled={!routes.length || loading} onPress={continueWithRoute}>
            <Text style={styles.continueText}>{draft.editingTripId ? 'Review Route Changes' : 'Review Trip'}</Text>
            <Feather name="arrow-right" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.offWhite },
  topControls: { position: 'absolute', top: 48, left: 18, right: 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  backButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  titlePill: { backgroundColor: '#fff', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 11, elevation: 3 },
  title: { fontSize: 16, fontWeight: '700', color: Colors.black },
  pin: { width: 17, height: 17, borderRadius: 9, borderWidth: 3, borderColor: '#fff' },
  sheetBackground: { backgroundColor: Colors.offWhite, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  handle: { width: 45, backgroundColor: '#9ca3af' },
  sheetHeader: { paddingHorizontal: 20, paddingTop: 7, paddingBottom: 8 },
  sheetTitle: { fontSize: 19, fontWeight: '700', color: Colors.black },
  sheetHint: { marginTop: 4, fontSize: 12, color: Colors.muted },
  options: { paddingHorizontal: 18, paddingBottom: 18 },
  option: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 14, padding: 14, marginTop: 9, backgroundColor: '#fff' },
  optionSelected: { borderColor: '#16a34a', borderWidth: 2 },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  optionTitle: { fontSize: 14, fontWeight: '700', color: Colors.black, flex: 1 },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  metrics: { marginTop: 7, color: Colors.black, fontSize: 13 },
  helper: { fontSize: 12, color: Colors.muted, lineHeight: 18, marginTop: 12 },
  error: { color: '#b91c1c', textAlign: 'center' },
  feedback: { alignItems: 'center', justifyContent: 'center', padding: 18, gap: 10 },
  retry: { backgroundColor: Colors.greenBtn, paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10 },
  retryText: { color: '#fff', fontWeight: '700' },
  footer: { paddingHorizontal: 18, paddingTop: 9, paddingBottom: 18, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  continueButton: { backgroundColor: Colors.greenBtn, borderRadius: 12, padding: 15, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  disabled: { opacity: 0.5 },
  continueText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
