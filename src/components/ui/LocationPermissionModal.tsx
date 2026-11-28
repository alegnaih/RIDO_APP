
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';

interface LocationPermissionModalProps {
  visible: boolean;
  canAskAgain: boolean;
  loading?: boolean;
  onAllow: () => void;
  onNotNow: () => void;
}

export function LocationPermissionModal({
  visible,
  canAskAgain,
  loading = false,
  onAllow,
  onNotNow,
}: LocationPermissionModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onNotNow}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconContainer}>
            <Feather
              name="map-pin"
              size={30}
              color={Colors.darkGreen}
            />
          </View>

          <Text style={styles.title}>
            Enable Your Location
          </Text>

          <Text style={styles.description}>
            RIDO uses your location to display your
            position on the map and support convoy
            navigation and safety features.
          </Text>

          <TouchableOpacity
            style={[
              styles.allowButton,
              loading && styles.disabledButton,
            ]}
            onPress={onAllow}
            disabled={loading}
            accessibilityRole="button"
          >
            {loading ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.allowText}>
                {canAskAgain
                  ? 'Allow Location'
                  : 'Open Device Settings'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.notNowButton}
            onPress={onNotNow}
            accessibilityRole="button"
          >
            <Text style={styles.notNowText}>
              Not Now
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  card: {
    width: '100%',
    maxWidth: 350,
    backgroundColor: Colors.offWhite,
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    elevation: 12,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.lightSurface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.darkGreen,
    textAlign: 'center',
    marginBottom: 12,
  },
  description: {
    fontSize: 14,
    lineHeight: 22,
    color: Colors.black,
    textAlign: 'center',
    marginBottom: 24,
  },
  allowButton: {
    width: '100%',
    minHeight: 48,
    backgroundColor: Colors.darkGreen,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabledButton: {
    opacity: 0.6,
  },
  allowText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.white,
  },
  notNowButton: {
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 24,
  },
  notNowText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.darkGreen,
  },
});
