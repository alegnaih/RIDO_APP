
import React from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../src/theme/colors';
import {
  TERMS_VERSION,
  TERMS_UPDATED_AT,
} from '../../src/constants/legal';

export default function TermsScreen() {
  const router = useRouter();

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Feather
            name="arrow-left"
            size={24}
            color={Colors.black}
          />
        </TouchableOpacity>

        <Text style={styles.heading}>
          Terms and Conditions
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.version}>
          Version {TERMS_VERSION} | {TERMS_UPDATED_AT}
        </Text>

        <Text style={styles.title}>1. Purpose</Text>
        <Text style={styles.body}>
          RIDO is a mobile application designed to assist
          motorcycle groups with trip planning, route
          coordination, and rider safety information.
        </Text>

        <Text style={styles.title}>2. User Responsibilities</Text>
        <Text style={styles.body}>
          Users must provide accurate registration
          information, protect their account credentials,
          and use the application responsibly.
        </Text>

        <Text style={styles.title}>3. Safe Riding</Text>
        <Text style={styles.body}>
          Riders must follow applicable traffic laws and
          avoid interacting with their phones while
          operating a motorcycle. RIDO is an assistance
          tool and does not replace safe riding practices,
          judgment, or official emergency services.
        </Text>

        <Text style={styles.title}>4. Trip Information</Text>
        <Text style={styles.body}>
          Trip organizers are responsible for reviewing
          scheduled routes, meeting points, destinations,
          and other trip information before departure.
        </Text>

        <Text style={styles.title}>5. External Services</Text>
        <Text style={styles.body}>
          RIDO uses services such as Firebase, Mapbox,
          and OpenWeather. Routes, weather forecasts,
          and location information may be incomplete,
          delayed, or inaccurate.
        </Text>

        <Text style={styles.title}>6. Safety Features</Text>
        <Text style={styles.body}>
          RIDO's safety-related features are intended
          to support coordination. Alerts and
          notifications may depend on GPS accuracy,
          network connectivity, device permissions,
          and service availability.
        </Text>

        <Text style={styles.title}>7. Account Use</Text>
        <Text style={styles.body}>
          Users must not impersonate other riders,
          misuse shared trip information, or attempt
          unauthorized access to other accounts.
        </Text>

        <Text style={styles.title}>8. Changes to Terms</Text>
        <Text style={styles.body}>
          These terms may be revised as the application
          develops. Material changes should be
          communicated to affected users.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 20,
    paddingTop: 55,
    paddingBottom: 20,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.black,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 50,
  },
  version: {
    fontSize: 12,
    color: Colors.muted,
    marginBottom: 20,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.black,
    marginTop: 18,
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 23,
    color: Colors.black,
  },
});
