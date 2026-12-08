import { useConfirmation } from '../../src/components/ui/ConfirmationProvider';
// app/(auth)/signup.tsx
import React, { useState, useCallback } from 'react';
import { StyleSheet, View, Text, Image, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '../../src/hooks/useAuth';
import { useAuthDraftStore } from '../../src/store/useAuthDraftStore';
import { AuthTextField } from '../../src/components/auth/AuthTextField';
import { AuthDivider } from '../../src/components/auth/AuthDivider';
import { RoadButton } from '../../src/components/ui/RoadButton';
import { GoogleSigninButton } from '../../src/components/auth/GoogleSigninButton';
import { isValidPhoneNumber, normalizePhoneNumber } from '../../src/utils/phone';
import { validatePassword } from '../../src/utils/passwordPolicy';
import { Colors } from '../../src/theme/colors';
import {Feather} from '@expo/vector-icons'
import { useRegistrationFlowStore } from '../../src/store/useRegistrationFlowStore';

export default function SignupScreen() {
  const confirm = useConfirmation();
  const router = useRouter();

  const { signUpWithEmail, signInWithGoogle, signOutGoogle, error, clearError, isLoading } = useAuth();

  const draft = useAuthDraftStore();
  const beginEmailSignup = useRegistrationFlowStore((state) => state.beginEmailSignup);
  const beginPhoneVerification = useRegistrationFlowStore((state) => state.beginPhoneVerification);
  const finishEmailSignup = useRegistrationFlowStore((state) => state.finishEmailSignup);
  const [formError, setFormError] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);

      useFocusEffect(
        useCallback(() => {
          clearError();
          setFormError(null);
        }, [clearError])
      );

  const clearMessages = () => {
    if (formError) setFormError(null);
    if (error) clearError();
  };

  const validate = (): string | null => {
    if (!draft.firstName.trim()) {
      return 'Please enter your first name.';
    }

    if (!draft.lastName.trim()) {
      return 'Please enter your last name.';
    }

    const email = draft.email.trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return 'Enter a valid email address.';
    }

    if (email.endsWith('.con') || email.endsWith('.cmo') || email.endsWith('.cpm')) {
      return 'Did you mean .com? Please check your email domain.';
    }

    const badDomains = ['gail.com', 'gamil.com', 'gmaill.com', 'yahoo.con', 'hotmail.con', 'outlook.con'];
    if (badDomains.some((domain) => email.includes(domain))) {
      return 'Please check your email spelling.';
    }
      
    const passwordError = validatePassword(draft.password);

    if (passwordError) {
      return passwordError;
    }

    if (draft.password !== draft.confirmPassword) {
      return 'Passwords do not match.';
    }

    // In the new flow the phone is verified AFTER account creation,
    // so we only validate that it's a well-formed number here.
    if (!isValidPhoneNumber(draft.phone)) {
      return 'Enter a valid mobile number, for example 09171234567.';
    }

    if (!termsAccepted) {
    return 'Please accept the Terms and Conditions.';
    }
    if (!privacyAcknowledged) {
      return 'Please acknowledge the Privacy Notice.';
    }

    return null;
  };

    const handleSignUp = async () => {
      const validationMessage = validate();

      if (validationMessage) {
        setFormError(validationMessage);
        return;
      }

      setFormError(null);

      const phone = normalizePhoneNumber(draft.phone);

      // Prevent the tab layout from interrupting
      // email registration and OTP verification.
      beginEmailSignup(phone);

      try {
        const success = await signUpWithEmail(
          {
            firstName: draft.firstName.trim(),
            middleName: draft.middleName.trim(),
            lastName: draft.lastName.trim(),
            suffix: draft.suffix.trim(),
          },
          draft.email.trim(),
          draft.password,
          phone
        );

        if (!success) {
          finishEmailSignup();
          return;
        }

        // Profile and legal records are now saved.
        draft.reset();
        setTermsAccepted(false);
        setPrivacyAcknowledged(false);

        // Consent batch has finished; OTP is now the only signup destination.
        beginPhoneVerification();
        router.replace({
          pathname: '/(auth)/phone-verify',
          params: { phone, flow: 'signup' },
        });
      } catch (caught) {
        finishEmailSignup();

        console.error(
          '[SIGNUP] Unexpected registration error:',
          caught
        );

        setFormError(
          'Unable to complete registration. Please try again.'
        );
      }
    };

  const handleGoogle = async () => {
    clearMessages();
    const result = await signInWithGoogle();
    
    if (result === 'LINK_PROMPT') {
      confirm(
        'Account Exists',
        'This email is already registered with a password. Do you want to log in instead?',
        [
          {
            text: 'No',
            style: 'cancel',
            onPress: async () => {
              await signOutGoogle();
            },
          },
          {
            text: 'Yes',
            onPress: async () => {
              const success = await signInWithGoogle(true);
              if (success) {
                draft.reset();
                router.replace('/(tabs)/map');
              }
            },
          },
        ],
      );
    } else if (result === true) {
      draft.reset();
      router.replace('/(tabs)/map');
    }
  };

  const canSubmit =
    Boolean(draft.firstName.trim()) &&
    Boolean(draft.lastName.trim()) &&
    Boolean(draft.email.trim()) &&
    Boolean(draft.password) &&
    Boolean(draft.confirmPassword) &&
    Boolean(draft.phone) &&
    termsAccepted &&
    privacyAcknowledged &&
    !isLoading;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.logoWrap}>
          <Image style={styles.logo} source={require('../../assets/icon.png')} resizeMode="contain" />
          <Text style={styles.subtitle}>Join the crew start riding with RIDO.</Text>
        </View>

        <View style={styles.form}>
        {/* First Name - Required */}
        <AuthTextField
          value={draft.firstName}
          onChangeText={(val) => {
            draft.setField('firstName', val);
            clearMessages();
          }}
          placeholder="First Name *"
          leftIcon="user"
          autoCapitalize="words"
          editable={!isLoading}
        />

        {/* Middle Name - Optional */}
        <AuthTextField
          value={draft.middleName}
          onChangeText={(val) => {
            draft.setField('middleName', val);
            clearMessages();
          }}
          placeholder="Middle Name (Optional)"
          leftIcon="user"
          autoCapitalize="words"
          editable={!isLoading}
        />

        {/* Last Name - Required */}
        <AuthTextField
          value={draft.lastName}
          onChangeText={(val) => {
            draft.setField('lastName', val);
            clearMessages();
          }}
          placeholder="Last Name *"
          leftIcon="user"
          autoCapitalize="words"
          editable={!isLoading}
        />

        {/* Suffix - Optional */}
        <AuthTextField
          value={draft.suffix}
          onChangeText={(val) => {
            draft.setField('suffix', val);
            clearMessages();
          }}
          placeholder="Suffix (Optional, e.g. Jr.)"
          leftIcon="user"
          autoCapitalize="words"
          editable={!isLoading}
        />

          <AuthTextField
            value={draft.email}
            onChangeText={(val) => { draft.setField('email', val); clearMessages(); }}
            placeholder="Email"
            leftIcon="email"
            keyboardType="email-address"
            autoCapitalize="none"
            editable={!isLoading}
          />

          <AuthTextField
            value={draft.password}
            onChangeText={(val) => { draft.setField('password', val); clearMessages(); }}
            placeholder={`Password`}
            leftIcon="lock"
            isPassword
            editable={!isLoading}
          />

          <AuthTextField
            value={draft.confirmPassword}
            onChangeText={(val) => { draft.setField('confirmPassword', val); clearMessages(); }}
            placeholder="Confirm password"
            leftIcon="lock"
            isPassword
            editable={!isLoading}
          />

          <AuthTextField
            value={draft.phone}
            onChangeText={(val) => { draft.setField('phone', val); clearMessages(); }}
            placeholder="Mobile number (e.g. 09171234567)"
            leftIcon="phone"
            keyboardType="phone-pad"
            editable={!isLoading}
          />

          <Text style={styles.verify}>
            We’ll send a verification code to this number after you create your account.
          </Text>

        {/* Terms acceptance */}
          <View style={styles.legalRow}>
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }}
              onPress={() => setTermsAccepted(!termsAccepted)} style={styles.checkbox}>
              <Feather name={termsAccepted ? 'check-square' : 'square'} size={22} color={Colors.darkGreen}/>
            </TouchableOpacity>

            <View style={styles.legalTextWrap}>
              <Text style={styles.legalText}>I agree to the{' '}</Text>

              <TouchableOpacity onPress={() => router.push('/legal/terms')}>
                <Text style={styles.legalLink}>Terms and Conditions</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Privacy acknowledgment */}
          <View style={styles.legalRow}>
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: privacyAcknowledged }}
              onPress={() => setPrivacyAcknowledged(!privacyAcknowledged)}style={styles.checkbox} >
              <Feather name={ privacyAcknowledged ? 'check-square': 'square'}size={22}color={Colors.darkGreen} />
            </TouchableOpacity>

            <View style={styles.legalTextWrap}>
              <Text style={styles.legalText}> I acknowledge that I have read the{' '} </Text>

              <TouchableOpacity onPress={() => router.push('/legal/privacy')}>
                <Text style={styles.legalLink}> Privacy Notice</Text>
              </TouchableOpacity>
            </View>
          </View>
          {formError && <Text style={styles.error}>{formError}</Text>}
          {error && <Text style={styles.error}>{error}</Text>}
        </View>

        <RoadButton title="Create Account" onPress={handleSignUp} disabled={!canSubmit} loading={isLoading} />

        <View style={styles.dividerWrap}><AuthDivider label="or" /></View>

        <View style={styles.googleWrap}>
          <GoogleSigninButton onPress={handleGoogle} loading={isLoading} />
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Already have an account? </Text>
          <TouchableOpacity onPress={() => router.replace('/(auth)/login')}>
            <Text style={styles.footerLink}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 30,
    paddingBottom: 32,
  },
  logoWrap: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logo: {
    width: 193,
    height: 152,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.black,
    textAlign: 'center',
  },
  form: {
    width: '100%',
    maxWidth: 340,
    alignSelf: 'center',
    gap: 10,
  },
  verify: {
    fontSize: 12,
    color: Colors.black,
    opacity: 0.7,
    marginBottom: 5,
  },
  error: {
    color: Colors.errorRed,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 12,
  },
  
  dividerWrap: {
    fontSize: 8,
    alignSelf: 'center',
  },

  googleWrap: {
    alignSelf: 'center',
    width: 327,
    height: 40.7,
    marginBottom: 8,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 12,
  },
  footerText: {
    fontSize: 13,
    color: Colors.black,
  },
  footerLink: {
    fontSize: 13,
    color: '#4285F4',
    fontWeight: '600',
  },

  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
    gap: 10,
  },

  checkbox: {
    paddingVertical: 3,
    paddingRight: 4,
  },

  legalTextWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },

  legalText: {
    fontSize: 12,
    lineHeight: 15,
    color: Colors.black,
  },

  legalLink: {
    fontSize: 12,
    lineHeight: 15,
    color: Colors.darkGreen,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});