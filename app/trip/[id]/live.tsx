import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { getLocationFreshness } from '../../../src/utils/liveLocation';
import { routeProgress, fetchMatchingManeuvers, type Maneuver } from '../../../src/utils/convoyNavigation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { collection, doc, getFirestore, onSnapshot, query, where } from '@react-native-firebase/firestore';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import MapboxGL from '@rnmapbox/maps';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../../../src/hooks/useAuth';
import { useConvoyTracking } from '../../../src/hooks/useConvoyTracking';
import { fetchRiderProfile } from '../../../src/api/profile';
import { useLocation } from '../../../src/hooks/useLocation';
import { Colors } from '../../../src/theme/colors';
import { Trip, type LocationPoint } from '../../../src/types/trips';
import { MapStyleSelector } from '../../../src/components/map/MapStyleSelector';
import { MAP_STYLES, useMapStore } from '../../../src/store/useMapStore';

function validCoordinate(p: unknown): p is number[] {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}
function routeFeature(raw: unknown) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const geometry = parsed?.type === 'Feature' ? parsed.geometry : parsed;
    if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2 || !geometry.coordinates.every(validCoordinate)) return null;
    return { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: geometry.coordinates as number[][] } };
  } catch { return null; }
}

export default function SharedLiveMapScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const focused = useIsFocused();
  const [state, setState] = useState<{ key: string; access: 'checking' | 'allowed' | 'denied'; trip: Trip | null }>({ key: '', access: 'checking', trip: null });
  const key = `${id}:${user?.uid ?? ''}`;
  useEffect(() => {
    setState({ key, access: 'checking', trip: null });
    if (!id || !user?.uid || !focused) return;
    let disposed = false, failed = false;
    let trip: Trip | null | undefined;
    let member: boolean | undefined;
    const publish = () => {
      if (disposed) return;
      const access = failed || trip === null || member === false ? 'denied' : trip && member ? 'allowed' : 'checking';
      setState({ key, access, trip: access === 'allowed' ? trip! : null });
    };
    const fail = () => { failed = true; publish(); };
    const db = getFirestore();
    const a = onSnapshot(doc(db, 'trips', id), { includeMetadataChanges: true }, snap => {
      trip = snap.metadata.fromCache ? undefined : snap.exists() && snap.data()?.status === 'active' ? { ...snap.data(), id: snap.id } as Trip : null;
      publish();
    }, fail);
    const b = onSnapshot(doc(db, 'trips', id, 'members', user.uid), { includeMetadataChanges: true }, snap => {
      member = snap.metadata.fromCache ? undefined : snap.exists() && snap.data()?.status === 'active' && snap.data()?.userId === user.uid;
      publish();
    }, fail);
    return () => { disposed = true; a(); b(); };
  }, [id, user?.uid, key, focused]);
  const back = () => id ? router.replace(`/trip/${id}`) : router.replace('/(tabs)/my-trips');
  if (!focused || state.key !== key || state.access !== 'allowed' || !state.trip) return (
    <SafeAreaView style={styles.center}>
      {state.access === 'checking' && <ActivityIndicator color={Colors.darkGreen} />}
      <Text style={styles.title}>{state.access === 'denied' ? 'Live session unavailable' : 'Checking trip access…'}</Text>
      <Text style={styles.muted}>An active trip and verified membership are required.</Text>
      <TouchableOpacity style={styles.primary} onPress={back}><Text style={styles.white}>Back to Trip Details</Text></TouchableOpacity>
    </SafeAreaView>
  );
  return <ConvoyMap key={key} trip={state.trip} uid={user!.uid} onBack={back} />;
}

function ConvoyMap({ trip, uid, onBack }: { trip: Trip; uid: string; onBack: () => void }) {
  const [consent, setConsent] = useState(false);
  const [showConsent, setShowConsent] = useState(true);
  return <SafeAreaView style={styles.page}>
    <View style={styles.header}><TouchableOpacity onPress={onBack} accessibilityLabel="Back to trip details"><Feather name="arrow-left" size={24} /></TouchableOpacity><View style={styles.flex}><Text style={styles.title} numberOfLines={1}>{trip.title}</Text><Text style={styles.muted}>{trip.leaderId === uid ? 'Convoy leader' : 'Rider'} · {trip.memberCount} members</Text></View><Text style={styles.active}>ACTIVE</Text></View>
    {showConsent ? <View style={styles.center}><Feather name="map-pin" size={40} color={Colors.darkGreen}/><Text style={styles.title}>Convoy location sharing</Text><Text style={styles.muted}>Your GPS coordinates will be sent to RIDO and visible to authorized members of this active convoy while sharing is enabled. If connectivity is lost, your last recorded position may remain visible. Stopping sharing hides it once the stop reaches the server. Optional background tracking continues while minimized or screen-locked, until you leave this screen or stop sharing. Use map controls only when safely parked.</Text><TouchableOpacity style={styles.primary} onPress={() => { setConsent(true); setShowConsent(false); }}><Text style={styles.white}>Enable Live Location Sharing</Text></TouchableOpacity><TouchableOpacity style={styles.secondary} onPress={() => { setConsent(false); setShowConsent(false); }}><Text>View route only</Text></TouchableOpacity></View> : <MapPanel trip={trip} uid={uid} consent={consent} onStop={() => setConsent(false)} onConsent={() => setShowConsent(true)} />}
  </SafeAreaView>;
}

function LocalPosition({ onPosition, onHeading }: { onPosition: (p: number[] | null) => void; onHeading: (h: number | null) => void }) {
  const { currentCoords, headingDegrees, permissionGranted, requestPermission, error, isLoading, canAskAgain } = useLocation();
  useEffect(() => { onPosition(permissionGranted && currentCoords ? [currentCoords.longitude, currentCoords.latitude] : null); }, [currentCoords, permissionGranted, onPosition]);
  useEffect(() => { onHeading(permissionGranted ? headingDegrees : null); }, [headingDegrees, permissionGranted, onHeading]);
  return !permissionGranted ? <TouchableOpacity style={styles.secondary} disabled={isLoading || !canAskAgain} onPress={() => void requestPermission()}><Text>{isLoading ? 'Checking GPS…' : canAskAgain ? 'Enable device location' : 'Enable location in device settings'}</Text></TouchableOpacity> : error ? <Text style={styles.muted}>{error}</Text> : null;
}

function MapPanel({ trip, uid, consent, onConsent, onStop }: { trip: Trip; uid: string; consent: boolean; onConsent: () => void; onStop: () => void }) {
  const camera = useRef<MapboxGL.Camera>(null);
  const map = useRef<MapboxGL.MapView>(null);
  const [position, setPosition] = useState<number[] | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const tracking = useConvoyTracking(trip.id, uid, consent && validCoordinate(position), backgroundEnabled);
  const enableBackground = async () => {
    const permission = await Location.requestBackgroundPermissionsAsync();
    if (permission.granted) setBackgroundEnabled(true);
  };
  const [roster, setRoster] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!consent) { setPosition(null); setHeading(null); setBackgroundEnabled(false); }
  }, [consent]);
  useEffect(() => {
    if (!consent) { setRoster([]); setNames({}); return; }
    let disposed = false;
    let revision = 0;
    const unsub = onSnapshot(query(collection(getFirestore(), 'trips', trip.id, 'members'), where('status', '==', 'active')), { includeMetadataChanges: true }, snap => {
      const token = ++revision;
      const ids = snap.metadata.fromCache ? [] : snap.docs.map(d => d.id);
      setRoster(ids);
      void Promise.all(ids.map(async id => {
        try { return [id, (await fetchRiderProfile(id))?.name || 'Rider'] as const; }
        catch { return [id, 'Rider'] as const; }
      })).then(entries => { if (!disposed && token === revision) setNames(Object.fromEntries(entries)); });
    }, () => { revision++; setRoster([]); setNames({}); });
    return () => { disposed = true; unsub(); };
  }, [trip.id, consent]);
  const sharing = consent && tracking.status === 'tracking';
  const freshness = (id: string) => {
    const loc = tracking.locations[id];
    if (!sharing || !loc || tracking.presence[id]?.sharing === false || loc.capturedAt > now + 10000) return null;
    const state = getLocationFreshness(loc, now);
    return state === 'live' && tracking.presence[id]?.online !== true ? 'stale' : state;
  };
  const isRecent = (id: string) => freshness(id) === 'live';
  const locationLabel = (id: string) => {
    const state = freshness(id), loc = tracking.locations[id];
    if (!state || !loc) return 'Not sharing / unavailable';
    const age = Math.max(0, Math.floor((now - Math.min(loc.capturedAt, loc.receivedAt))/1000));
    return state === 'live' ? 'Live' : `${state === 'stale' ? 'Stale' : 'Last known'} · ${age < 60 ? `${age}s` : `${Math.floor(age/60)}m`} ago`;
  };
  const sharingCount = roster.filter(isRecent).length;

  const [follow, setFollow] = useState(false);
  const [northUp, setNorthUp] = useState(false);
  const [mapHeading, setMapHeading] = useState(0);
  const [mapHeight, setMapHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [sheetIndex, setSheetIndex] = useState(0);
  const minHeight = Math.min(112, Math.max(48, Math.floor(mapHeight * .4)));
  const maxHeight = Math.max(minHeight + 1, Math.min(Math.ceil((contentHeight || 240) + 32), Math.floor(mapHeight * .65)));
  const snapPoints = useMemo(() => [minHeight, maxHeight], [minHeight, maxHeight]);
  const sheetHeight = sheetIndex === 1 ? maxHeight : minHeight;
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);
  const canUseGPS = consent && mapReady && validCoordinate(position);
  useEffect(() => { if (!canUseGPS) setFollow(false); }, [canUseGPS]);
  const { styleIndex } = useMapStore();
  useEffect(() => { setMapReady(false); setMapError(false); }, [styleIndex]);
  const route = useMemo(() => routeFeature(trip.routeGeometry), [trip.routeGeometry]);
  const points = useMemo(() => [trip.meetingPoint ?? trip.startPoint, ...(trip.stopovers ?? []), trip.endPoint].filter((p): p is LocationPoint => !!p?.location && validCoordinate([p.location.longitude, p.location.latitude])), [trip.meetingPoint, trip.startPoint, trip.stopovers, trip.endPoint]);
  const bounds = useMemo(() => {
    const all = [...(route?.geometry.coordinates ?? []), ...points.map(p => [p.location.longitude, p.location.latitude])];
    if (!all.length) return null;
    let west=180,east=-180,south=90,north=-90;
    for (const [x,y] of all) { west=Math.min(west,x); east=Math.max(east,x); south=Math.min(south,y); north=Math.max(north,y); }
    return { ne:[east+0.0001,north+0.0001], sw:[west-0.0001,south-0.0001] };
  }, [route, points]);
  useEffect(() => {
    if (!follow || !mapReady || !position) return;
    camera.current?.setCamera({ centerCoordinate: position, zoomLevel: 17, pitch: northUp ? 0 : 40, heading: northUp ? 0 : heading ?? 0, padding: { paddingTop: 20, paddingBottom: sheetHeight + 16, paddingLeft: 0, paddingRight: 0 }, animationDuration: 400 });
  }, [follow, mapReady, position, heading, northUp, sheetHeight]);
  const overview = () => {
    setFollow(false);
    if (bounds) camera.current?.setCamera({ bounds: { ...bounds, paddingTop:45, paddingBottom:sheetHeight+45, paddingLeft:45, paddingRight:45 }, heading:0, pitch:0, animationDuration:450 });
  };
  const zoom = async (delta: number) => { setFollow(false); try { const z = await map.current?.getZoom(); if (typeof z === 'number') camera.current?.zoomTo(Math.max(2, Math.min(20,z+delta)), 250); } catch {} };
  const seconds = trip.routeLegDurations?.length && trip.routeLegDurations.every(n => Number.isFinite(n) && n >= 0) ? trip.routeLegDurations.reduce((a,b)=>a+b,0) : null;
  const [maneuvers, setManeuvers] = useState<Maneuver[]>([]);
  const [audio, setAudio] = useState(false);
  const spoken = useRef('');
  useEffect(() => {
    setManeuvers([]);
    if (!consent || !route) return;
    const controller = new AbortController();
    void fetchMatchingManeuvers(points, route.geometry.coordinates, controller.signal).then(v => { if (!controller.signal.aborted) setManeuvers(v); }).catch(() => {});
    return () => controller.abort();
  }, [consent, route, points]);
  const progress = useMemo(() => {
    if (!route || !position || !consent) return null;
    try { return routeProgress(route.geometry.coordinates, position, seconds); } catch { return null; }
  }, [route, position, seconds, consent]);
  const next = progress && !progress.offRoute ? maneuvers.find(m => m.alongKm >= progress.alongKm + .015) : undefined;
  useEffect(() => {
    if (!audio || !consent || !follow || !progress) return;
    const message = progress.offRoute ? 'You are away from the saved convoy route.' : next && next.alongKm-progress.alongKm <= .2 ? next.instruction : '';
    if (message && spoken.current !== message) { spoken.current = message; void Speech.stop(); Speech.speak(message); }
  }, [audio, consent, follow, progress, next]);
  useEffect(() => { if (!audio || !consent || !follow) { spoken.current = ''; void Speech.stop(); } return () => { void Speech.stop(); }; }, [audio, consent, follow]);
  return <>
    <View style={styles.banner}><Feather name="navigation" size={22} color={Colors.darkGreen}/><View style={styles.flex}><Text style={styles.bold}>{progress?.offRoute ? "Away from saved route" : next?.instruction ?? "Route overview"}</Text><Text style={styles.muted}>{sharingCount} riders sharing</Text></View></View>
    <View style={styles.map} onLayout={e => setMapHeight(e.nativeEvent.layout.height)}>
      <MapboxGL.MapView ref={map} style={StyleSheet.absoluteFillObject} styleURL={(MAP_STYLES[styleIndex] ?? MAP_STYLES[0]).url} scaleBarEnabled={false} onCameraChanged={event => { if (event.gestures.isGestureActive) setFollow(false); setMapHeading(event.properties.heading); }} onDidFinishLoadingMap={() => { setMapReady(true); setMapError(false); }} onDidFinishLoadingStyle={() => { setMapReady(true); setMapError(false); }} onMapLoadingError={() => setMapError(true)}>
        <MapboxGL.Camera ref={camera} defaultSettings={bounds ? { bounds: { ...bounds, paddingTop:45,paddingBottom:45,paddingLeft:45,paddingRight:45 } } : { centerCoordinate:[121,14.6],zoomLevel:10 }} />
        {route && <MapboxGL.ShapeSource id="convoy-route" shape={route}><MapboxGL.LineLayer id="convoy-route-line" style={{lineColor:Colors.lineRoute,lineWidth:6,lineCap:'round',lineJoin:'round'}}/></MapboxGL.ShapeSource>}
        {points.map((p,i) => <MapboxGL.MarkerView key={`point-${i}`} allowOverlap={true} coordinate={[p.location.longitude,p.location.latitude]}><View style={[styles.pin,{backgroundColor:i===0?Colors.darkGreen:i===points.length-1?Colors.errorRed:Colors.warning}]}><Text style={styles.white}>{i===0?'S':i===points.length-1?'E':i}</Text></View></MapboxGL.MarkerView>)}
        {consent && roster.filter(id => id !== uid && freshness(id) !== null).map(id => {
          const loc = tracking.locations[id];
          return <MapboxGL.MarkerView key={`rider-${id}`} allowOverlap={true} coordinate={[loc.longitude, loc.latitude]}><View style={{alignItems:'center'}}><View style={[styles.pin,{backgroundColor:freshness(id)==='lastKnown'?'#888888':freshness(id)==='stale'?'#d97706':id===trip.leaderId?'#ca8a04':'#16a34a'}]}><Text style={styles.white}>{id===trip.leaderId?'L':'R'}</Text></View><Text numberOfLines={1} style={{backgroundColor:Colors.white,color:Colors.black,maxWidth:120,paddingHorizontal:4,borderRadius:4,fontSize:10}}>{names[id] || 'Rider'} · {locationLabel(id)}</Text></View></MapboxGL.MarkerView>;
        })}
        {consent && position && <MapboxGL.MarkerView allowOverlap={true} coordinate={position}><View style={[styles.pin,{backgroundColor:'#2563eb'}]}><Feather name="navigation" color="white" size={16} style={{transform:[{rotate:`${heading === null ? 0 : heading-mapHeading-45}deg`}]}}/></View></MapboxGL.MarkerView>}
      </MapboxGL.MapView>
      <View style={styles.controls}>{([{icon:'plus',label:'Zoom in',action:()=>void zoom(1),disabled:!mapReady},{icon:'minus',label:'Zoom out',action:()=>void zoom(-1),disabled:!mapReady},{icon:'crosshair',label:'Recenter on my location',action:()=>{setFollow(false); if(position) camera.current?.setCamera({centerCoordinate:position,zoomLevel:16,pitch:0,heading:0,padding:{paddingTop:20,paddingBottom:sheetHeight+16,paddingLeft:0,paddingRight:0},animationDuration:400});},disabled:!canUseGPS},{icon:'maximize',label:'Route overview',action:overview,disabled:!mapReady||!bounds}] as const).map(c=><TouchableOpacity key={c.icon} accessibilityLabel={c.label} disabled={c.disabled} onPress={c.action} style={[styles.control,c.disabled&&{opacity:.45}]}><Feather name={c.icon} size={23}/></TouchableOpacity>)}<TouchableOpacity accessibilityLabel="Follow my location" disabled={!canUseGPS} onPress={()=>setFollow(true)} style={[styles.control,follow&&{backgroundColor:Colors.darkGreen},!canUseGPS&&{opacity:.45}]}><Feather name="navigation" size={23} color={follow?Colors.white:Colors.black}/></TouchableOpacity><TouchableOpacity accessibilityLabel={northUp?'Switch to heading up':'Switch to north up'} disabled={!canUseGPS} onPress={()=>{setNorthUp(v=>!v);setFollow(true);}} style={[styles.control,!canUseGPS&&{opacity:.45}]}><Feather name="compass" size={23}/><Text style={{fontSize:9}}>{northUp?'N':'Heading'}</Text></TouchableOpacity></View>
      <MapStyleSelector style={{ left: 12, top: 12 }} />
      {mapError && <View style={styles.notice}><Text>Map loading failed. Check your connection.</Text></View>}
      {!route && <View style={styles.notice}><Text>No saved route geometry. Waypoints only.</Text></View>}
    {mapHeight > 0 && <BottomSheet index={0} snapPoints={snapPoints} enableDynamicSizing={false} enablePanDownToClose={false} onChange={setSheetIndex} backgroundStyle={styles.sheetBackground} handleIndicatorStyle={{backgroundColor:Colors.muted}}>
      <BottomSheetScrollView><View style={styles.footer} onLayout={e=>setContentHeight(e.nativeEvent.layout.height)}><Text style={styles.bold}>Destination: {trip.endPoint?.name ?? 'Unavailable'}</Text><View style={styles.metrics}><View><Text style={styles.muted}>Planned distance</Text><Text style={styles.title}>{trip.totalDistance ?? '—'}</Text></View><View><Text style={styles.muted}>Planned duration</Text><Text style={styles.title}>{seconds===null?'—':`${Math.round(seconds/60)} min`}</Text></View></View><Text style={styles.muted}>{progress ? `${progress.remainingKm.toFixed(1)} km remaining · ${progress.remainingSeconds === null ? "ETA unavailable" : `~${Math.ceil(progress.remainingSeconds/60)} min remaining`}` : "Live route progress unavailable"}</Text>{consent ? <LocalPosition onPosition={setPosition} onHeading={setHeading}/> : <TouchableOpacity style={styles.secondary} onPress={onConsent}><Text>Enable live location sharing</Text></TouchableOpacity>}{consent && <><TouchableOpacity style={styles.secondary} onPress={()=>setAudio(v=>!v)}><Text>Audio guidance: {audio?"On":"Off"}</Text></TouchableOpacity>{Platform.OS === "android" && <TouchableOpacity style={styles.secondary} onPress={()=>{if(backgroundEnabled)setBackgroundEnabled(false);else void enableBackground().catch(()=>{});}}><Text>Background tracking: {backgroundEnabled?"On":"Off"}</Text></TouchableOpacity>}<Text style={styles.muted}>{maneuvers.length ? "Saved-route instructions available" : "Turn instructions unavailable for this saved route"}</Text><Text style={styles.bold}>Convoy members · {sharingCount} sharing</Text><Text style={styles.muted}>Tracking: {tracking.status}</Text>{tracking.error && <Text style={styles.muted}>{tracking.error} — stop sharing and try again once connected.</Text>}{roster.map(id => <View key={id} style={styles.metrics}><Text style={styles.muted}>{id===uid?'You':names[id]||'Rider'}{id===trip.leaderId?' · Leader':''}</Text><Text style={styles.muted}>{locationLabel(id)}</Text></View>)}<TouchableOpacity style={styles.secondary} onPress={onStop}><Text style={{color:Colors.errorRed}}>Stop sharing location</Text></TouchableOpacity></>}{!consent && <Text style={styles.muted}>Route only · Location sharing disabled.</Text>}</View></BottomSheetScrollView></BottomSheet>}
    </View>
  </>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:Colors.offWhite},flex:{flex:1},center:{flex:1,justifyContent:'center',alignItems:'center',padding:24,gap:16,backgroundColor:Colors.offWhite},header:{flexDirection:'row',alignItems:'center',gap:12,padding:14},title:{fontSize:18,fontWeight:'700',color:Colors.black},bold:{fontSize:15,fontWeight:'700',color:Colors.black},muted:{fontSize:12,color:Colors.muted},active:{color:Colors.greenBtn,fontWeight:'700',fontSize:12},white:{color:Colors.white,fontWeight:'700'},primary:{backgroundColor:Colors.darkGreen,padding:14,borderRadius:12,alignItems:'center'},secondary:{padding:10,alignItems:'center',borderWidth:1,borderColor:Colors.lightGray,borderRadius:10},banner:{flexDirection:'row',alignItems:'center',gap:12,padding:12,backgroundColor:Colors.greenBg},map:{flex:1,minHeight:160},controls:{position:'absolute',right:12,top:12,gap:5},control:{width:44,height:44,borderRadius:12,backgroundColor:Colors.white,alignItems:'center',justifyContent:'center',elevation:3},pin:{width:30,height:30,borderRadius:15,borderWidth:2,borderColor:Colors.white,alignItems:'center',justifyContent:'center'},notice:{position:'absolute',left:8,top:65,right:65,backgroundColor:Colors.white,padding:8,borderRadius:8},sheetBackground:{backgroundColor:Colors.offWhite,borderTopLeftRadius:24,borderTopRightRadius:24},footer:{padding:14,gap:8},metrics:{flexDirection:'row',justifyContent:'space-between'}});
