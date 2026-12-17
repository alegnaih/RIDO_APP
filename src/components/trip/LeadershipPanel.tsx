import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { convoyAction, type ConvoyView } from '../../services/convoyService';
import type { Trip } from '../../types/trips';

export function LeadershipPanel({ trip, uid, names }: { trip: Trip; uid: string; names: Record<string,string> }) {
  const [data,setData]=useState<ConvoyView|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [foreground,setForeground]=useState(AppState.currentState==='active');
  const [clock,setClock]=useState(Date.now());
  const mounted=useRef(false);
  const generation=useRef(0);
  const locked=useRef(false);
  const leader=trip.leaderId===uid;
  const name=(id:string)=>id===uid?'You':names[id]||'Rider';
  useEffect(()=>{mounted.current=true;const sub=AppState.addEventListener('change',s=>setForeground(s==='active'));return()=>{mounted.current=false;generation.current++;sub.remove();};},[]);
  useEffect(()=>{
    if(!foreground)return;
    let cancelled=false, running=false;
    const tick=async()=>{if(running||locked.current)return;running=true;const g=generation.current;try{const view=await convoyAction<ConvoyView>(trip.id,'view');if(!cancelled&&g===generation.current){setData(view);setError('');}}catch(e){if(!cancelled&&g===generation.current)setError(e instanceof Error?e.message:'Leadership unavailable');}finally{running=false;}};
    void tick();const timer=setInterval(()=>void tick(),5000);const seconds=setInterval(()=>setClock(Date.now()),1000);
    return()=>{cancelled=true;clearInterval(timer);clearInterval(seconds);};
  },[trip.id,uid,foreground]);
  const request=data?.request;
  const pending=request?.status==='pending'&&request.expiresAt>clock;
  const run=async(action:'request'|'accept'|'decline'|'cancel',target?:string,expected?:number)=>{
    if(locked.current)return;locked.current=true;generation.current++;setBusy(true);setError('');
    try{await convoyAction(trip.id,action,undefined,target,expected);const view=await convoyAction<ConvoyView>(trip.id,'view');if(mounted.current){setData(view);setClock(Date.now());}}
    catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Leadership operation failed');}
    finally{locked.current=false;if(mounted.current)setBusy(false);}
  };
  const confirm=(action:'request'|'accept'|'decline'|'cancel',target?:string)=>{
    const expected=request?.requestedAt;
    Alert.alert('Confirm leadership action',action==='request'?`Request ${name(target!)} to become convoy leader?`:`${action[0].toUpperCase()+action.slice(1)} this leadership request? Only use controls while safely parked.`,[{text:'Back',style:'cancel'},{text:'Confirm',onPress:()=>void run(action,target,expected)}]);
  };
  const button=(label:string,onPress:()=>void)=><TouchableOpacity disabled={busy} style={[s.button,busy&&{opacity:.5}]} onPress={onPress}><Text>{label}</Text></TouchableOpacity>;
  return <View style={s.panel}><Text style={s.title}>Lead-Swap Protocol</Text><Text>Current leader: {name(trip.leaderId)}</Text><Text>Use controls only while safely parked.</Text>{error?<Text style={{color:'#b91c1c'}}>{error}</Text>:null}{!data?<Text>Loading leadership status…</Text>:pending&&request?<><Text>{name(request.requestedBy)} requested {name(request.requestedTo)} to lead.</Text><Text>Approximately {Math.max(0,Math.ceil((request.expiresAt-clock)/1000))} seconds remaining</Text>{request.requestedTo===uid&&<>{button('Accept leadership',()=>confirm('accept'))}{button('Decline',()=>confirm('decline'))}</>}{leader&&button('Cancel request',()=>confirm('cancel'))}</>:<>{request&&<Text>Last request: {request.status==='pending'?'expired':request.status}</Text>}{leader?<>{data.roster.filter(id=>id!==uid).map(id=><View key={id}>{button(`Request ${name(id)} to lead`,()=>confirm('request',id))}</View>)}{data.roster.length<=1&&<Text>No other active riders.</Text>}</>:<Text>No pending leadership request.</Text>}</>}</View>;
}
const s=StyleSheet.create({panel:{gap:8,paddingVertical:12},title:{fontSize:16,fontWeight:'700'},button:{padding:10,borderWidth:1,borderColor:'#9ca3af',borderRadius:8}});
