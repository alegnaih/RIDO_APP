import React, { useEffect, useRef, useState } from 'react';
import { AppState, Alert, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { convoyAction, type ConvoyView } from '../../services/convoyService';
import { calculateLocationDistance } from '../../utils/liveLocation';
import type { Trip } from '../../types/trips';
import type { LiveLocation } from '../../types/liveLocation';

export function CheckpointPanel({ trip, uid, names, location, tracking }: { trip: Trip; uid: string; names: Record<string,string>; location?: LiveLocation; tracking: boolean }) {
  const stops = trip.stopovers ?? [];
  const [selected, setSelected] = useState(stops[0]?.id ?? '');
  const [data, setData] = useState<ConvoyView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const latest = useRef({ stops, location, tracking });
  latest.current = { stops, location, tracking };
  const previous = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; const sub = AppState.addEventListener('change', s => setForeground(s === 'active')); return () => { alive.current = false; sub.remove(); }; }, []);
  useEffect(() => {
    if (!foreground || !stops.length) return;
    let cancelled = false, running = false;
    const tick = async () => {
      if (running || cancelled) return;
      running = true;
      try {
        const { stops, location, tracking } = latest.current;
        const view = await convoyAction<ConvoyView>(trip.id, 'view');
        if (cancelled) return;
        setData(view); setError('');
        const nearby = new Set<string>();
        if (tracking && location) for (const stop of stops) {
          if (calculateLocationDistance(location, stop.location) <= 100 && !view.arrivals.find(a => a.id === stop.id)?.users.some(a => a.userId === uid)) nearby.add(stop.id);
        }
        for (const id of new Set([...previous.current, ...nearby])) {
          if (cancelled) return;
          await convoyAction(trip.id, 'observe', id);
        }
        previous.current = nearby;
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : 'Checkpoint unavailable'); }
      finally { running = false; }
    };
    void tick(); const timer = setInterval(() => void tick(), 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [trip.id, uid, foreground, stops.length]);
  const confirm = (id: string) => Alert.alert('Confirm arrival?', 'Only confirm riders you have verified at this checkpoint while safely parked.', [{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:async()=>{
    setBusy(true); try { await convoyAction(trip.id,'confirm',selected,id); const view = await convoyAction<ConvoyView>(trip.id,'view'); if(alive.current){setData(view);setError('');} } catch(e){if(alive.current)setError(e instanceof Error?e.message:'Confirmation failed');} finally{if(alive.current)setBusy(false);}
  }}]);
  if (!stops.length) return <Text>No planned checkpoints.</Text>;
  const arrivals = data?.arrivals.find(a=>a.id===selected)?.users ?? [];
  const roster = data?.roster ?? [];
  return <View style={s.panel}><Text style={s.title}>Checkpoint headcount</Text><Text>Use controls only while safely parked.</Text>{stops.map((stop,i)=><TouchableOpacity key={stop.id} style={[s.button,selected===stop.id&&s.selected]} onPress={()=>setSelected(stop.id)}><Text>{i+1}. {stop.name}</Text></TouchableOpacity>)}{error ? <Text style={{color:'#b91c1c'}}>{error}</Text>:null}{!data?<Text>Loading checkpoint attendance…</Text>:<><Text style={s.title}>{roster.filter(id=>arrivals.some(a=>a.userId===id)).length} / {roster.length} arrived</Text>{roster.map(id=>{const a=arrivals.find(a=>a.userId===id);return <View key={id} style={s.row}><View style={{flex:1}}><Text>{id===uid?'You':names[id]||'Rider'}{id===trip.leaderId?' · Leader':''}</Text><Text>{a?`Arrived · ${a.method} · ${new Date(a.arrivedAt).toLocaleTimeString()}`:'Awaiting'}</Text></View>{!a&&trip.leaderId===uid&&<TouchableOpacity disabled={busy} style={s.button} onPress={()=>confirm(id)}><Text>Confirm</Text></TouchableOpacity>}</View>})}</>}</View>;
}
const s=StyleSheet.create({panel:{gap:8,paddingVertical:12},title:{fontSize:16,fontWeight:'700'},button:{padding:10,borderWidth:1,borderColor:'#9ca3af',borderRadius:8},selected:{backgroundColor:'#d1fae5'},row:{flexDirection:'row',alignItems:'center',gap:8}});
