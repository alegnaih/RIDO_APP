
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
  PRIVACY_VERSION,
  PRIVACY_UPDATED_AT,
} from '../../src/constants/legal';

export default function PrivacyScreen() {
  const router = useRouter();

  const Section = ({
    title,
    children,
  }: {
    title: string;
    children: React.ReactNode;
  }) => (
    <View style={styles.section}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{children}</Text>
    </View>
  );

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
          Privacy Notice
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.version}>
          Version {PRIVACY_VERSION} | {PRIVACY_UPDATED_AT}
        </Text>

        <Section title="1. Information We Collect">
          RIDO processes registration information such
          as names, email addresses, verified phone
          numbers, and account identifiers. It also
          processes trip schedules, routes, and
          membership information.
        </Section>

        <Section title="2. Why We Use This Information">
          Information is used to create and maintain
          rider accounts, authenticate users, organize
          trips, manage convoy membership, and provide
          requested application features.
        </Section>

        <Section title="3. Location Information">
          RIDO requests foreground location access
          for supported map and location features.

          Future live convoy tracking will require
          separate controls and clear information
          about when location sharing starts, who
          may view it, and when sharing stops.
        </Section>

        <Section title="4. Third-Party Services">
          RIDO uses Firebase for authentication and
          application data, Mapbox for mapping and
          routes, and OpenWeather for forecast data.

          These integrations may process information
          necessary to provide their services.
        </Section>

        <Section title="5. Data Access and Security">
          Personal information should be accessible
          only to users or services authorized for
          its intended purpose. RIDO's access rules
          and privacy safeguards are being strengthened
          before production deployment.
        </Section>

        <Section title="6. Data Retention">
          RIDO will establish documented retention
          periods and deletion procedures appropriate
          to the purpose of each data category.

          Final retention periods must be defined
          before public deployment.
        </Section>

        <Section title="7. Your Privacy Rights">
          Under applicable Philippine data privacy
          law, users may exercise rights such as
          being informed, accessing personal data,
          requesting corrections, and requesting
          deletion where applicable.
        </Section>

        <Section title="8. Privacy Contact">
          The RIDO project team must provide the
          designated privacy contact and request
          procedure before public deployment.
        </Section>

        <Text style={styles.note}>
          Development notice: This document must
          be completed and approved before RIDO
          is released for real-world use.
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
  section: {
    marginBottom: 20,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.black,
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 23,
    color: Colors.black,
  },
  note: {
    fontSize: 12,
    color: Colors.muted,
    fontStyle: 'italic',
    marginTop: 12,
  },
});
