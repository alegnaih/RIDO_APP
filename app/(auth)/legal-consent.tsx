import { useConfirmation } from '../../src/components/ui/ConfirmationProvider';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { getFirebaseAuth } from '../../src/api/firebase';
import { getLegalAcknowledgmentStatus, recordRegistrationAcknowledgements } from '../../src/api/legal';
import { TERMS_VERSION, PRIVACY_VERSION } from '../../src/constants/legal';
import { Colors } from '../../src/theme/colors';
import { RoadButton } from '../../src/components/ui/RoadButton';
import { useAuth } from '../../src/hooks/useAuth';
import { useRegistrationFlowStore } from '../../src/store/useRegistrationFlowStore';

export default function LegalConsentScreen() {
  const confirm = useConfirmation();
  const router = useRouter();
  const { signOut } = useAuth();
  const phase = useRegistrationFlowStore((state) => state.phase);
  const pendingPhone = useRegistrationFlowStore((state) => state.pendingPhone);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    // During email signup, do not check or show the second legal form.
    if (phase !== 'idle') return () => { mounted = false; };

    async function checkRecords() {
      setChecking(true);
      const uid = getFirebaseAuth().currentUser?.uid;
      if (!uid) {
        router.replace('/(auth)/login');
        return;
      }
      try {
        const status = await getLegalAcknowledgmentStatus(uid);
        if (!mounted) return;
        setTermsAccepted(status.termsAccepted);
        setPrivacyAcknowledged(status.privacyAcknowledged);
        if (status.complete) {
          setRedirecting(true);
          router.replace('/(tabs)/map');
        }
      } catch (caught) {
        if (mounted) {
          console.error('[LEGAL] Failed to check records:', caught);
          setError('Could not verify your acknowledgments. Please check your connection.');
        }
      } finally {
        if (mounted) setChecking(false);
      }
    }
    checkRecords();
    return () => { mounted = false; };
  }, [router, phase]);

  const handleContinue = async () => {
    if (!termsAccepted || !privacyAcknowledged) {
      setError('Please accept the Terms and acknowledge the Privacy Notice.');
      return;
    }
    const uid = getFirebaseAuth().currentUser?.uid;
    if (!uid) {
      router.replace('/(auth)/login');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordRegistrationAcknowledgements(uid);
      const status = await getLegalAcknowledgmentStatus(uid);
      if (!status.complete) throw new Error('Legal acknowledgments could not be verified.');
      setRedirecting(true);
      router.replace('/(tabs)/map');
    } catch (caught) {
      console.error('[LEGAL] Failed to save acknowledgments:', caught);
      setError('Unable to save your acknowledgment. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDecline = () => {
    confirm('Decline and Sign Out',
      'You will be signed out if you do not accept the Terms and acknowledge the Privacy Notice.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out', style: 'destructive', onPress: async () => {
          if (await signOut()) router.replace('/(auth)/login');
        } },
      ]);
  };

  // A route already queued by the auth listener cannot show this form during signup.
  if (phase === 'verifying') {
    return <Redirect href={{ pathname: '/(auth)/phone-verify', params: { phone: pendingPhone, flow: 'signup' } }} />;
  }
  if (phase === 'creating' || checking || redirecting) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.darkGreen} />
        <Text style={styles.loadingText}>Checking your account...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Before You Continue</Text>
      <Text style={styles.description}>
        Please review RIDO's current Terms and Conditions and Privacy Notice.
      </Text>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Terms and Conditions</Text>
        <Text style={styles.version}>Version {TERMS_VERSION}</Text>
        <TouchableOpacity onPress={() => router.push('/legal/terms')} style={styles.linkRow}>
          <Feather name="file-text" size={18} color={Colors.darkGreen} />
          <Text style={styles.link}>Read Terms and Conditions</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setTermsAccepted((v) => !v)} style={styles.checkRow}
          accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }}>
          <Feather name={termsAccepted ? 'check-square' : 'square'} size={23} color={Colors.darkGreen} />
          <Text style={styles.checkText}>I agree to the Terms and Conditions.</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Privacy Notice</Text>
        <Text style={styles.version}>Version {PRIVACY_VERSION}</Text>
        <TouchableOpacity onPress={() => router.push('/legal/privacy')} style={styles.linkRow}>
          <Feather name="shield" size={18} color={Colors.darkGreen} />
          <Text style={styles.link}>Read Privacy Notice</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setPrivacyAcknowledged((v) => !v)} style={styles.checkRow}
          accessibilityRole="checkbox" accessibilityState={{ checked: privacyAcknowledged }}>
          <Feather name={privacyAcknowledged ? 'check-square' : 'square'} size={23} color={Colors.darkGreen} />
          <Text style={styles.checkText}>I acknowledge that I have read the Privacy Notice.</Text>
        </TouchableOpacity>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <RoadButton title="Accept and Continue" onPress={handleContinue}
        disabled={saving || !termsAccepted || !privacyAcknowledged} loading={saving} />
      <TouchableOpacity onPress={handleDecline} disabled={saving} style={styles.decline}>
        <Text style={styles.declineText}>Decline and Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 65, paddingBottom: 40 },
  title: { fontSize: 25, fontWeight: '700', color: Colors.darkGreen, marginBottom: 12 },
  description: { fontSize: 14, lineHeight: 22, color: Colors.black, marginBottom: 24 },
  card: { padding: 18, borderRadius: 14, backgroundColor: Colors.white, marginBottom: 16 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: Colors.black },
  version: { fontSize: 12, color: Colors.muted, marginTop: 4, marginBottom: 16 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 22 },
  link: { color: Colors.darkGreen, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkText: { flex: 1, fontSize: 13, lineHeight: 20, color: Colors.black },
  error: { color: Colors.errorRed, fontSize: 13, marginBottom: 14 },
  decline: { alignSelf: 'center', padding: 15, marginTop: 12 },
  declineText: { color: Colors.muted, fontSize: 13 },
  loadingContainer: { flex: 1, backgroundColor: Colors.offWhite, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 15, color: Colors.black, fontSize: 13 },
});
