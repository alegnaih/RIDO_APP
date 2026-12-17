import { ManageMembers } from '../../../src/components/trip/ManageMembers';
import { useConfirmation } from '../../../src/components/ui/ConfirmationProvider';
import { endTrip } from '../../../src/services/tripService';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { getLocationFreshness } from '../../../src/utils/liveLocation';
import { routeProgress, fetchMatchingManeuvers, type Maneuver } from '../../../src/utils/convoyNavigation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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

function shortInstruction(value: string) {
  return value.replace(/^Bear (right|left)\b/i, 'Keep $1').replace(/^Make a slight (right|left)/i, 'Keep $1').replace(/^Make a (right|left) turn/i, 'Turn $1').replace(/^(Continue|Proceed) straight/i, 'Go straight').replace(/^You have arrived at your destination.*$/i, "You've arrived");
}
function ModernSwitch({ value, disabled = false, onValueChange, label }: { value: boolean; disabled?: boolean; onValueChange: (v: boolean) => void; label: string }) {
  const offset = useRef(new Animated.Value(value ? 22 : 0)).current;
  useEffect(() => { const animation = Animated.timing(offset, { toValue: value ? 22 : 0, duration: 160, useNativeDriver: true }); animation.start(); return () => animation.stop(); }, [value, offset]);
  return <TouchableOpacity accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{checked:value,disabled}} disabled={disabled} onPress={()=>onValueChange(!value)} style={{width:52,height:44,justifyContent:'center',opacity:disabled ? .45 : 1}}>
    <View style={{width:52,height:30,borderRadius:15,padding:4,backgroundColor:value?'#4c6b50':'#bdc3b5'}}><Animated.View style={{width:22,height:22,borderRadius:11,backgroundColor:'#fff',alignItems:'center',justifyContent:'center',transform:[{translateX:offset}]}}><Feather name={value?'check':'minus'} size={12} color={value?'#4c6b50':'#899184'}/></Animated.View></View>
  </TouchableOpacity>;
}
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

    {showConsent ? <View style={styles.center}><Feather name="map-pin" size={40} color={Colors.darkGreen}/><Text style={styles.title}>Convoy location sharing</Text><Text style={styles.muted}>Your GPS coordinates will be sent to RIDO and visible to authorized members of this active convoy while sharing is enabled. If connectivity is lost, your last recorded position may remain visible. Stopping sharing hides it once the stop reaches the server. Optional background tracking continues while minimized or screen-locked, until you leave this screen or stop sharing. Use map controls only when safely parked.</Text><TouchableOpacity style={styles.primary} onPress={() => { setConsent(true); setShowConsent(false); }}><Text style={styles.white}>Enable Live Location Sharing</Text></TouchableOpacity><TouchableOpacity style={styles.secondary} onPress={() => { setConsent(false); setShowConsent(false); }}><Text>View route only</Text></TouchableOpacity><TouchableOpacity onPress={onBack}><Text>Back to trip details</Text></TouchableOpacity></View> : <MapPanel trip={trip} uid={uid} consent={consent} onBack={onBack} onStop={() => setConsent(false)} onConsent={() => setConsent(true)} />}
  </SafeAreaView>;
}

function LocalPosition({ onPosition, onHeading }: { onPosition: (p: number[] | null) => void; onHeading: (h: number | null) => void }) {
  const { currentCoords, headingDegrees, permissionGranted, requestPermission, error, isLoading, canAskAgain } = useLocation();
  useEffect(() => { onPosition(permissionGranted && currentCoords ? [currentCoords.longitude, currentCoords.latitude] : null); }, [currentCoords, permissionGranted, onPosition]);
  useEffect(() => { onHeading(permissionGranted ? headingDegrees : null); }, [headingDegrees, permissionGranted, onHeading]);
  return !permissionGranted ? <TouchableOpacity style={styles.secondary} disabled={isLoading || !canAskAgain} onPress={() => void requestPermission()}><Text>{isLoading ? 'Checking GPS…' : canAskAgain ? 'Enable device location' : 'Enable location in device settings'}</Text></TouchableOpacity> : error ? <Text style={styles.muted}>{error}</Text> : null;
}

function MapPanel({ trip, uid, consent, onConsent, onStop, onBack }: { trip: Trip; uid: string; consent: boolean; onConsent: () => void; onStop: () => void; onBack: () => void }) {
  const sheetRef = useRef<BottomSheet>(null);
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
  const confirm = useConfirmation();
  const [manage,setManage]=useState(false); const [selectedRider,setSelectedRider]=useState<string|null>(null);
  const [profiles,setProfiles]=useState<Record<string,{first:string;last:string}>>({});
  const [roster, setRoster] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!consent) { setPosition(null); setHeading(null); setBackgroundEnabled(false); }
  }, [consent]);
  useEffect(() => {

    let disposed = false;
    let revision = 0;
    const unsub = onSnapshot(query(collection(getFirestore(), 'trips', trip.id, 'members'), where('status', '==', 'active')), { includeMetadataChanges: true }, snap => {
      const token = ++revision;
      const ids = snap.metadata.fromCache ? [] : snap.docs.map(d => d.id);
      setRoster(ids);
      void Promise.all(ids.map(async id => {
        try { const p=await fetchRiderProfile(id); return [id,p?.name||[p?.firstName,p?.lastName].filter(Boolean).join(' ')||'Rider',{first:p?.firstName||'',last:p?.lastName||''}] as const; }
        catch { return [id,'Rider',{first:'',last:''}] as const; }
      })).then(entries => { if (!disposed && token === revision) {setNames(Object.fromEntries(entries.map(([id,name])=>[id,name])));setProfiles(Object.fromEntries(entries.map(([id,,p])=>[id,p])));} });
    }, () => { revision++; setRoster([]); setNames({}); });
    return () => { disposed = true; unsub(); };
  }, [trip.id]);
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
  const markerStatus=(id:string)=>tracking.presence[id]?.online!==true?'Offline':freshness(id)==='live'?'Live':'Stale';
  const speed=(id:string)=>freshness(id)==='live'&&typeof tracking.locations[id]?.speedKph==='number'?`${Math.round(tracking.locations[id].speedKph!)} km/h`:'Speed unavailable';
  const sharingCount = roster.filter(isRecent).length;

  const [follow, setFollow] = useState(false);
  const [northUp, setNorthUp] = useState(false);
  const [mapHeading, setMapHeading] = useState(0);
  const [mapHeight, setMapHeight] = useState(0);
  const [bannerHeight,setBannerHeight]=useState(68);
  const controlTop=bannerHeight+20;
  const [contentHeight, setContentHeight] = useState(0);
  const [sheetIndex, setSheetIndex] = useState(0);

  const minHeight = Math.min(128, Math.max(48, Math.floor(mapHeight * .4)));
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
    if (bounds) camera.current?.setCamera({ bounds: { ...bounds, paddingTop:controlTop+8, paddingBottom:sheetHeight+45, paddingLeft:45, paddingRight:45 }, heading:0, pitch:0, animationDuration:450 });
  };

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
    const message = progress.offRoute ? 'You are away from the saved convoy route.' : next && next.alongKm-progress.alongKm <= .2 ? shortInstruction(next.instruction) : '';
    if (message && spoken.current !== message) { spoken.current = message; void Speech.stop(); Speech.speak(message); }
  }, [audio, consent, follow, progress, next]);
  useEffect(() => { if (!audio || !consent || !follow) { spoken.current = ''; void Speech.stop(); } return () => { void Speech.stop(); }; }, [audio, consent, follow]);
  return <>

    <View style={styles.map} onLayout={e => setMapHeight(e.nativeEvent.layout.height)}>
      <MapboxGL.MapView ref={map} style={StyleSheet.absoluteFillObject} styleURL={(MAP_STYLES[styleIndex] ?? MAP_STYLES[0]).url} scaleBarEnabled={false} onCameraChanged={event => { if (event.gestures.isGestureActive) setFollow(false); setMapHeading(event.properties.heading); }} onDidFinishLoadingMap={() => { setMapReady(true); setMapError(false); }} onDidFinishLoadingStyle={() => { setMapReady(true); setMapError(false); }} onMapLoadingError={() => setMapError(true)}>
        <MapboxGL.Camera ref={camera} defaultSettings={bounds ? { bounds: { ...bounds, paddingTop:controlTop+8,paddingBottom:45,paddingLeft:45,paddingRight:45 } } : { centerCoordinate:[121,14.6],zoomLevel:10 }} />
        {route && <MapboxGL.ShapeSource id="convoy-route" shape={route}><MapboxGL.LineLayer id="convoy-route-line" style={{lineColor:Colors.lineRoute,lineWidth:6,lineCap:'round',lineJoin:'round'}}/></MapboxGL.ShapeSource>}
        {points.map((p,i) => <MapboxGL.MarkerView key={`point-${i}`} allowOverlap={true} coordinate={[p.location.longitude,p.location.latitude]}><View style={[styles.pin,{backgroundColor:i===0?Colors.darkGreen:i===points.length-1?Colors.errorRed:Colors.warning}]}><Text style={styles.white}>{i===0?'S':i===points.length-1?'E':i}</Text></View></MapboxGL.MarkerView>)}
        {consent && roster.filter(id => id !== uid && freshness(id) !== null).map(id => {
          const loc = tracking.locations[id];
          const parts=(names[id]||'Rider').split(/\s+/); const first=profiles[id]?.first||parts[0];const last=profiles[id]?.last||(parts.length>1?parts[parts.length-1]:'');const initials=(first[0]+(last[0]||'')).toUpperCase();const label=first+(last?'.'+last[0].toUpperCase():'');const palette=['#7858b6','#397eab','#a34d73','#407c77','#95612e','#5366a5'];const color=palette[Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%palette.length];const state=markerStatus(id);const border=state==='Live'?'#4c6b50':state==='Stale'?'#c58c26':'#777d80';
          return <MapboxGL.MarkerView key={`rider-${id}`} allowOverlap={true} coordinate={[loc.longitude,loc.latitude]}><TouchableOpacity accessibilityLabel={`View ${names[id]||'rider'}`} onPress={()=>setSelectedRider(id)} style={{alignItems:'center'}}><View style={[styles.pin,{width:38,height:38,borderRadius:19,backgroundColor:color,borderColor:border,borderWidth:3}]}><Text style={styles.white}>{initials}</Text></View><Text style={{backgroundColor:Colors.white,color:border,borderColor:border,borderWidth:1,padding:4,borderRadius:6,fontSize:11}}>{label}{id===trip.leaderId?' · Leader':''}{state!=='Live'?' · '+state:''}</Text></TouchableOpacity></MapboxGL.MarkerView>;
        })}
        {consent && position && <MapboxGL.MarkerView allowOverlap={true} coordinate={position}><View style={[styles.pin,{backgroundColor:'#2563eb'}]}><Feather name="navigation" color="white" size={16} style={{transform:[{rotate:`${heading === null ? 0 : heading-mapHeading-45}deg`}]}}/></View></MapboxGL.MarkerView>}
      </MapboxGL.MapView>
    <View style={styles.banner} onLayout={e=>setBannerHeight(e.nativeEvent.layout.height)}><Feather name={next && /\b(right)\b/i.test(next.instruction) ? "corner-up-right" : next && /\b(left)\b/i.test(next.instruction) ? "corner-up-left" : "navigation"} size={22} color={Colors.white}/><View style={styles.flex}><Text style={[styles.bold,{color:Colors.white}]}>{progress?.offRoute ? "Off route" : next ? shortInstruction(next.instruction) : "Follow saved route"}</Text><Text style={[styles.muted,{color:Colors.white}]}>{sharingCount} riders sharing</Text></View></View>
      <View style={[styles.controls,{top:controlTop}]}><TouchableOpacity accessibilityLabel={audio?"Mute audio guidance":"Enable audio guidance"} accessibilityState={{checked:audio}} onPress={()=>setAudio(v=>!v)} style={styles.control}><Feather name={audio?"volume-2":"volume-x"} size={23} color={Colors.darkGreen}/></TouchableOpacity>{([{icon:'crosshair',label:'Recenter on my location',action:()=>{setFollow(false); if(position) camera.current?.setCamera({centerCoordinate:position,zoomLevel:16,pitch:0,heading:0,padding:{paddingTop:controlTop+8,paddingBottom:sheetHeight+16,paddingLeft:0,paddingRight:0},animationDuration:400});},disabled:!canUseGPS},{icon:'maximize',label:'Route overview',action:overview,disabled:!mapReady||!bounds}] as const).map(c=><TouchableOpacity key={c.icon} accessibilityLabel={c.label} disabled={c.disabled} onPress={c.action} style={[styles.control,c.disabled&&{opacity:.45}]}><Feather name={c.icon} size={23}/></TouchableOpacity>)}<TouchableOpacity accessibilityLabel="Follow my location" disabled={!canUseGPS} onPress={()=>setFollow(true)} style={[styles.control,follow&&{backgroundColor:Colors.darkGreen},!canUseGPS&&{opacity:.45}]}><Feather name="navigation" size={23} color={follow?Colors.white:Colors.black}/></TouchableOpacity><TouchableOpacity accessibilityLabel={northUp?'Switch to heading up':'Switch to north up'} disabled={!canUseGPS} onPress={()=>{setNorthUp(v=>!v);setFollow(true);}} style={[styles.control,!canUseGPS&&{opacity:.45}]}><Feather name="compass" size={23}/><Text style={{fontSize:9}}>{northUp?'N':'Heading'}</Text></TouchableOpacity></View>
      <MapStyleSelector style={{ left: 12, top: controlTop }} />
      <View style={{position:'absolute',left:12,top:controlTop+60,gap:8}}><View accessible accessibilityLabel="SOS — coming soon, not operational" accessibilityState={{disabled:true}} style={[styles.control,{backgroundColor:'#ad504d',opacity:.65}]}><Text style={styles.white}>SOS</Text></View><View accessible accessibilityLabel="Ask AI — coming soon" accessibilityState={{disabled:true}} style={[styles.control,{opacity:.65,width:64}]}><Feather name="message-circle" size={18}/><Text style={{fontSize:10}}>Ask AI</Text></View></View>
      {mapError && <View style={styles.notice}><Text>Map loading failed. Check your connection.</Text></View>}
      {!route && <View style={styles.notice}><Text>No saved route geometry. Waypoints only.</Text></View>}
    {mapHeight > 0 && <BottomSheet ref={sheetRef} index={0} snapPoints={snapPoints} enableDynamicSizing={false} enablePanDownToClose={false} onChange={setSheetIndex} backgroundStyle={styles.sheetBackground} handleIndicatorStyle={{backgroundColor:Colors.muted}}>
      <BottomSheetScrollView><View style={styles.footer} onLayout={e=>setContentHeight(e.nativeEvent.layout.height)}>
        <View style={styles.summary}><Feather name="map-pin" size={22} color={Colors.darkGreen}/><View style={styles.flex}><Text style={styles.muted} numberOfLines={1}>Going to {trip.endPoint?.name ?? 'destination'}</Text><Text style={styles.eta}>{progress && !progress.offRoute && progress.remainingSeconds !== null ? new Date(now+progress.remainingSeconds*1000).toLocaleTimeString('en-PH',{hour:'numeric',minute:'2-digit'}) : 'ETA unavailable'}</Text><Text style={styles.muted}>{progress ? `${progress.remainingKm.toFixed(1)} km · ${progress.remainingSeconds===null?'—':Math.ceil(progress.remainingSeconds/60)+' min'}` : 'Live route progress unavailable'}</Text></View><View style={{flexDirection:'row',gap:6}}>{(['bell','camera'] as const).map(icon=><View key={icon} accessible accessibilityLabel={`${icon==='bell'?'Notifications':'Mile Mark'} — coming soon`} accessibilityState={{disabled:true}} style={[styles.roundTool,{opacity:.55}]}><Feather name={icon} size={21} color={Colors.darkGreen}/></View>)}</View></View>
        <View style={styles.tools}><Text style={styles.toolsTitle}>{trip.leaderId===uid?'LEADER TOOLS':'CONVOY TOOLS'}</Text><Text style={styles.muted}>{trip.leaderId===uid?'Manage your convoy trip and members':'View convoy members and riding preferences'}</Text><View style={styles.toolRow}>{trip.leaderId===uid&&<View style={[styles.tile,{opacity:.55}]} accessibilityState={{disabled:true}}><Feather name="edit-2" size={18} color={Colors.darkGreen}/><View style={styles.flex}><Text style={styles.bold}>Edit Route</Text><Text style={styles.muted}>Coming soon</Text></View></View>}<TouchableOpacity style={styles.tile} onPress={()=>setManage(true)}><Feather name="users" size={19} color={Colors.darkGreen}/><View style={styles.flex}><Text style={styles.bold}>Members</Text><Text style={styles.muted}>{trip.leaderId===uid?'Manage members':'View members'}</Text></View></TouchableOpacity></View>
        {Platform.OS==='android'&&<View style={styles.toggleRow}><View style={styles.flex}><Text style={styles.bold}>Background tracking</Text><Text style={styles.muted}>Track while outside the app.</Text></View><ModernSwitch label="Background tracking" value={backgroundEnabled&&consent} disabled={!consent} onValueChange={v=>{if(!v)setBackgroundEnabled(false);else void enableBackground().catch(()=>confirm('Background tracking unavailable','Check location permissions.',[{text:'OK'}]));}}/></View>}
        <View style={styles.toggleRow}><Text style={[styles.bold,styles.flex]}>Location sharing</Text><ModernSwitch label="Location sharing" value={consent} onValueChange={v=>{if(v)confirm('Resume location sharing?','Your live location will be visible to authorized convoy members again.',[{text:'Cancel',style:'cancel'},{text:'Resume sharing',onPress:onConsent}]);else confirm('Stop sharing location?','Your location will no longer be shared with the convoy.',[{text:'Cancel',style:'cancel'},{text:'Stop sharing',onPress:onStop}]);}}/></View>
        <View style={styles.toolRow}><TouchableOpacity style={[styles.pill,{backgroundColor:'#788477'}]} onPress={()=>confirm('Exit convoy?','Your tracking session will stop. The trip remains active.',[{text:'Cancel',style:'cancel'},{text:'Exit',onPress:onBack}])}><Text style={styles.white}>EXIT CONVOY</Text></TouchableOpacity>{trip.leaderId===uid&&<TouchableOpacity style={[styles.pill,{backgroundColor:Colors.errorRed}]} onPress={()=>confirm('End convoy?','This ends the trip for everyone.',[{text:'Cancel',style:'cancel'},{text:'End',style:'destructive',onPress:()=>{void endTrip(trip.id).then(onBack).catch(e=>confirm('Unable to end convoy',String(e),[{text:'OK'}]));}}])}><Text style={styles.white}>END CONVOY</Text></TouchableOpacity>}</View></View>
        {consent && <LocalPosition onPosition={setPosition} onHeading={setHeading}/>}
        <Text style={styles.muted}>{consent?`Tracking: ${tracking.status} · ${sharingCount} sharing`:'Route only · Location sharing disabled'}</Text>{tracking.error&&<Text style={styles.muted}>{tracking.error} — stop sharing and try again once connected.</Text>}
      </View></BottomSheetScrollView></BottomSheet>}
      <ManageMembers trip={trip} uid={uid} names={names} location={consent?tracking.locations[uid]:undefined} tracking={sharing} visible={manage} onClose={()=>setManage(false)} selectedRider={selectedRider} onClearRider={()=>setSelectedRider(null)} status={locationLabel} speed={speed} floatingBottom={sheetHeight+8} />
    </View>
  </>;
}
const styles=StyleSheet.create({toggleRow:{flexDirection:"row",alignItems:"center",gap:8},page:{flex:1,backgroundColor:Colors.offWhite},flex:{flex:1},center:{flex:1,justifyContent:'center',alignItems:'center',padding:24,gap:16,backgroundColor:Colors.offWhite},header:{flexDirection:'row',alignItems:'center',gap:12,padding:14},title:{fontSize:18,fontWeight:'700',color:Colors.black},bold:{fontSize:15,fontWeight:'700',color:Colors.black},muted:{fontSize:12,color:Colors.muted},active:{color:Colors.greenBtn,fontWeight:'700',fontSize:12},white:{color:Colors.white,fontWeight:'700'},primary:{backgroundColor:Colors.darkGreen,padding:14,borderRadius:12,alignItems:'center'},secondary:{padding:10,alignItems:'center',borderWidth:1,borderColor:Colors.lightGray,borderRadius:10},banner:{position:'absolute',top:8,left:8,right:8,flexDirection:'row',alignItems:'center',gap:12,padding:12,borderRadius:16,backgroundColor:Colors.darkGreen},map:{flex:1,minHeight:160},controls:{position:'absolute',right:12,top:12,gap:5},control:{width:44,height:44,borderRadius:12,backgroundColor:Colors.white,alignItems:'center',justifyContent:'center',elevation:3},pin:{width:30,height:30,borderRadius:15,borderWidth:2,borderColor:Colors.white,alignItems:'center',justifyContent:'center'},notice:{position:'absolute',left:8,top:65,right:65,backgroundColor:Colors.white,padding:8,borderRadius:8},sheetBackground:{backgroundColor:Colors.offWhite,borderTopLeftRadius:24,borderTopRightRadius:24},summary:{flexDirection:'row',alignItems:'center',gap:10,minHeight:78},eta:{fontSize:23,fontWeight:'700',color:Colors.darkGreen},roundTool:{width:40,height:40,borderRadius:20,backgroundColor:'#e1e5d3',alignItems:'center',justifyContent:'center'},tools:{backgroundColor:'#e1e5d3',padding:12,borderRadius:16,gap:8},toolsTitle:{fontWeight:'700',color:Colors.darkGreen,fontSize:14},toolRow:{flexDirection:'row',gap:8},tile:{flex:1,flexDirection:'row',alignItems:'center',gap:6,backgroundColor:'#f8f7ef',padding:10,borderRadius:10},pill:{flex:1,paddingVertical:12,borderRadius:24,alignItems:'center'},footer:{padding:14,gap:8},metrics:{flexDirection:'row',justifyContent:'space-between'}});
