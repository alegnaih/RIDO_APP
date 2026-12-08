import React, { createContext, useContext, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, type AlertButton } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';

type Request = { title: string; message: string; buttons: AlertButton[] };
type Confirm = (title: string, message: string, buttons: AlertButton[]) => void;
const Context = createContext<Confirm | null>(null);
export function useConfirmation(): Confirm {
  const confirm = useContext(Context);
  if (!confirm) throw new Error('ConfirmationProvider missing');
  return confirm;
}
export function ConfirmationProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const current = useRef<Request | null>(null);
  const confirm: Confirm = (title, message, buttons) => {
    if (current.current) return;
    current.current = { title, message, buttons };
    setRequest(current.current);
  };
  const choose = (button?: AlertButton) => {
    if (!current.current) return;
    current.current = null;
    setRequest(null);
    button?.onPress?.();
  };
  const destructive = request?.buttons.some(b => b.style === 'destructive');
  return <Context.Provider value={confirm}>{children}
    <Modal visible={!!request} transparent animationType="fade" onRequestClose={() => choose(request?.buttons.find(b => b.style === 'cancel'))}>
      <View style={styles.overlay}><View style={styles.card} accessibilityViewIsModal>
      <Feather
        name={
          request?.title === 'Profile Picture' ||
          request?.title === 'Header Picture'
            ? 'camera'
            : request?.title === 'Start Trip?'
              ? 'play-circle'
              : request?.title === 'End Trip?'
                ? 'stop-circle'
                : destructive
                  ? 'alert-circle'
                  : 'help-circle'
        }
        size={36}
        color={destructive ? Colors.errorRed : Colors.darkGreen}
      />        
      <Text style={styles.title}>{request?.title}</Text><Text style={styles.message}>{request?.message}</Text>
        <View style={styles.actions}>{request?.buttons.map((b, i) => <TouchableOpacity key={i} accessibilityRole="button" style={[styles.button, b.style === 'cancel' ? styles.cancel : { backgroundColor: b.style === 'destructive' ? Colors.errorRed : Colors.greenBtn }]} onPress={() => choose(b)}><Text style={[styles.label, { color: b.style === 'cancel' ? Colors.black : Colors.white }]}>{b.text}</Text></TouchableOpacity>)}</View>
      </View></View>
    </Modal>
  </Context.Provider>;
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, borderRadius: 24, backgroundColor: Colors.offWhite, padding: 24, alignItems: 'center', gap: 14 },
  title: { fontSize: 20, fontWeight: '700', color: Colors.black, textAlign: 'center' },
  message: { fontSize: 15, color: Colors.muted, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8, width: '100%' },
  button: { flex: 1, minWidth: 100, minHeight: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', padding: 10 },
  cancel: { borderWidth: 1, borderColor: Colors.darkGreen }, label: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
