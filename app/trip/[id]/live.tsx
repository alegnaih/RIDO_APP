import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { doc, getFirestore, onSnapshot } from '@react-native-firebase/firestore';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import MapboxGL from '@rnmapbox/maps';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../../../src/hooks/useAuth';
import { useLocation } from '../../../src/hooks/useLocation';
import { Colors } from '../../../src/theme/colors';
import { Trip } from '../../../src/types/trips';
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
    {showConsent ? <View style={styles.center}><Feather name="map-pin" size={40} color={Colors.darkGreen}/><Text style={styles.title}>Convoy location sharing</Text><Text style={styles.muted}>In the upcoming live tracking feature, your location will be shared with authorized convoy members while you participate. This preview only displays your location on your own device. Use map controls only when safely parked.</Text><TouchableOpacity style={styles.primary} onPress={() => { setConsent(true); setShowConsent(false); }}><Text style={styles.white}>Continue with location</Text></TouchableOpacity><TouchableOpacity style={styles.secondary} onPress={() => setShowConsent(false)}><Text>View route only</Text></TouchableOpacity></View> : <MapPanel trip={trip} consent={consent} onConsent={() => setShowConsent(true)} />}
  </SafeAreaView>;
}

function LocalPosition({ onPosition, onHeading }: { onPosition: (p: number[] | null) => void; onHeading: (h: number | null) => void }) {
  const { currentCoords, headingDegrees, permissionGranted, requestPermission, error, isLoading, canAskAgain } = useLocation();
  useEffect(() => { onPosition(permissionGranted && currentCoords ? [currentCoords.longitude, currentCoords.latitude] : null); }, [currentCoords, permissionGranted, onPosition]);
  useEffect(() => { onHeading(permissionGranted ? headingDegrees : null); }, [headingDegrees, permissionGranted, onHeading]);
  return !permissionGranted ? <TouchableOpacity style={styles.secondary} disabled={isLoading || !canAskAgain} onPress={() => void requestPermission()}><Text>{isLoading ? 'Checking GPS…' : canAskAgain ? 'Enable device location' : 'Enable location in device settings'}</Text></TouchableOpacity> : error ? <Text style={styles.muted}>{error}</Text> : null;
}

function MapPanel({ trip, consent, onConsent }: { trip: Trip; consent: boolean; onConsent: () => void }) {
  const camera = useRef<MapboxGL.Camera>(null);
  const map = useRef<MapboxGL.MapView>(null);
  const [position, setPosition] = useState<number[] | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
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
  const { styleIndex } = useMapStore();
  useEffect(() => { setMapReady(false); setMapError(false); }, [styleIndex]);
  const route = useMemo(() => routeFeature(trip.routeGeometry), [trip.routeGeometry]);
  const points = useMemo(() => [trip.meetingPoint ?? trip.startPoint, ...(trip.stopovers ?? []), trip.endPoint].filter(p => p?.location && validCoordinate([p.location.longitude, p.location.latitude])), [trip.meetingPoint, trip.startPoint, trip.stopovers, trip.endPoint]);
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
  return <>
    <View style={styles.banner}><Feather name="navigation" size={22} color={Colors.darkGreen}/><View style={styles.flex}><Text style={styles.bold}>Route overview</Text><Text style={styles.muted}>Turn guidance and rider tracking not connected yet</Text></View></View>
    <View style={styles.map} onLayout={e => setMapHeight(e.nativeEvent.layout.height)}>
      <MapboxGL.MapView ref={map} style={StyleSheet.absoluteFillObject} styleURL={(MAP_STYLES[styleIndex] ?? MAP_STYLES[0]).url} scaleBarEnabled={false} onCameraChanged={event => { if (event.gestures.isGestureActive) setFollow(false); setMapHeading(event.properties.heading); }} onDidFinishLoadingMap={() => { setMapReady(true); setMapError(false); }} onDidFinishLoadingStyle={() => { setMapReady(true); setMapError(false); }} onMapLoadingError={() => setMapError(true)}>
        <MapboxGL.Camera ref={camera} defaultSettings={bounds ? { bounds: { ...bounds, paddingTop:45,paddingBottom:45,paddingLeft:45,paddingRight:45 } } : { centerCoordinate:[121,14.6],zoomLevel:10 }} />
        {route && <MapboxGL.ShapeSource id="convoy-route" shape={route}><MapboxGL.LineLayer id="convoy-route-line" style={{lineColor:Colors.lineRoute,lineWidth:6,lineCap:'round',lineJoin:'round'}}/></MapboxGL.ShapeSource>}
        {points.map((p,i) => <MapboxGL.MarkerView key={`point-${i}`} allowOverlap={true} coordinate={[p.location.longitude,p.location.latitude]}><View style={[styles.pin,{backgroundColor:i===0?Colors.darkGreen:i===points.length-1?Colors.errorRed:Colors.warning}]}><Text style={styles.white}>{i===0?'S':i===points.length-1?'E':i}</Text></View></MapboxGL.MarkerView>)}
        {consent && position && <MapboxGL.MarkerView allowOverlap={true} coordinate={position}><View style={[styles.pin,{backgroundColor:'#2563eb'}]}><Feather name="navigation" color="white" size={16} style={{transform:[{rotate:`${heading === null ? 0 : heading-mapHeading-45}deg`}]}}/></View></MapboxGL.MarkerView>}
      </MapboxGL.MapView>
      <View style={styles.controls}>{([{icon:'plus',label:'Zoom in',action:()=>void zoom(1),disabled:!mapReady},{icon:'minus',label:'Zoom out',action:()=>void zoom(-1),disabled:!mapReady},{icon:'crosshair',label:'Recenter on my location',action:()=>{setFollow(false); if(position) camera.current?.setCamera({centerCoordinate:position,zoomLevel:16,pitch:0,heading:0,padding:{paddingTop:20,paddingBottom:sheetHeight+16,paddingLeft:0,paddingRight:0},animationDuration:400});},disabled:!mapReady||!position},{icon:'maximize',label:'Route overview',action:overview,disabled:!mapReady||!bounds}] as const).map(c=><TouchableOpacity key={c.icon} accessibilityLabel={c.label} disabled={c.disabled} onPress={c.action} style={[styles.control,c.disabled&&{opacity:.45}]}><Feather name={c.icon} size={23}/></TouchableOpacity>)}<TouchableOpacity accessibilityLabel="Follow my location" disabled={!mapReady||!position} onPress={()=>setFollow(true)} style={[styles.control,follow&&{backgroundColor:Colors.darkGreen},(!mapReady||!position)&&{opacity:.45}]}><Feather name="navigation" size={23} color={follow?Colors.white:Colors.black}/></TouchableOpacity><TouchableOpacity accessibilityLabel={northUp?'Switch to heading up':'Switch to north up'} disabled={!mapReady||!position} onPress={()=>{setNorthUp(v=>!v);setFollow(true);}} style={styles.control}><Feather name="compass" size={23}/><Text style={{fontSize:9}}>{northUp?'N':'Heading'}</Text></TouchableOpacity></View>
      <MapStyleSelector style={{ left: 12, top: 12 }} />
      {mapError && <View style={styles.notice}><Text>Map loading failed. Check your connection.</Text></View>}
      {!route && <View style={styles.notice}><Text>No saved route geometry. Waypoints only.</Text></View>}
    {mapHeight > 0 && <BottomSheet index={0} snapPoints={snapPoints} enableDynamicSizing={false} enablePanDownToClose={false} onChange={setSheetIndex} backgroundStyle={styles.sheetBackground} handleIndicatorStyle={{backgroundColor:Colors.muted}}>
      <BottomSheetScrollView><View style={styles.footer} onLayout={e=>setContentHeight(e.nativeEvent.layout.height)}><Text style={styles.bold}>Destination: {trip.endPoint?.name ?? 'Unavailable'}</Text><View style={styles.metrics}><View><Text style={styles.muted}>Planned distance</Text><Text style={styles.title}>{trip.totalDistance ?? '—'}</Text></View><View><Text style={styles.muted}>Planned duration</Text><Text style={styles.title}>{seconds===null?'—':`${Math.round(seconds/60)} min`}</Text></View></View><Text style={styles.muted}>Live ETA / remaining distance: unavailable · Audio guidance: not connected</Text>{consent ? <LocalPosition onPosition={setPosition} onHeading={setHeading}/> : <TouchableOpacity style={styles.secondary} onPress={onConsent}><Text>Enable local position</Text></TouchableOpacity>}<Text style={styles.muted}>Preview only · No location is uploaded.</Text></View></BottomSheetScrollView></BottomSheet>}
    </View>
  </>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:Colors.offWhite},flex:{flex:1},center:{flex:1,justifyContent:'center',alignItems:'center',padding:24,gap:16,backgroundColor:Colors.offWhite},header:{flexDirection:'row',alignItems:'center',gap:12,padding:14},title:{fontSize:18,fontWeight:'700',color:Colors.black},bold:{fontSize:15,fontWeight:'700',color:Colors.black},muted:{fontSize:12,color:Colors.muted},active:{color:Colors.greenBtn,fontWeight:'700',fontSize:12},white:{color:Colors.white,fontWeight:'700'},primary:{backgroundColor:Colors.darkGreen,padding:14,borderRadius:12,alignItems:'center'},secondary:{padding:10,alignItems:'center',borderWidth:1,borderColor:Colors.lightGray,borderRadius:10},banner:{flexDirection:'row',alignItems:'center',gap:12,padding:12,backgroundColor:Colors.greenBg},map:{flex:1,minHeight:160},controls:{position:'absolute',right:12,top:12,gap:5},control:{width:44,height:44,borderRadius:12,backgroundColor:Colors.white,alignItems:'center',justifyContent:'center',elevation:3},pin:{width:30,height:30,borderRadius:15,borderWidth:2,borderColor:Colors.white,alignItems:'center',justifyContent:'center'},notice:{position:'absolute',left:8,top:65,right:65,backgroundColor:Colors.white,padding:8,borderRadius:8},sheetBackground:{backgroundColor:Colors.offWhite,borderTopLeftRadius:24,borderTopRightRadius:24},footer:{padding:14,gap:8},metrics:{flexDirection:'row',justifyContent:'space-between'}});
