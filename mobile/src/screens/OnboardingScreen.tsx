import React, {useState} from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {BrandLogo} from '../components/BrandLogo';
import {RadarSweep} from '../components/RadarSweep';
import {
  Body,
  PrimaryButton,
  Screen,
  Title,
  palette,
} from '../components/ui';
import {
  CONSENT_LABEL,
  saveOnboardingComplete,
} from '../components/ConsentGate';

const STEPS = [
  {
    key: 'welcome',
    title: 'Check a room with more confidence',
    body: 'Safeteed walks you through Wi-Fi, Bluetooth, lens and IR, then a short physical check. You get clues to inspect, not a guarantee that a room is camera-free.',
  },
  {
    key: 'privacy',
    title: 'Your scan stays on this phone',
    body: 'During a sweep, Safeteed uses location, the camera, Bluetooth, and the local network. Photos stay on this device unless you choose to submit a report. Safeteed never asks for your photo library.',
  },
  {
    key: 'age',
    title: 'One quick confirmation',
    body: 'Safeteed is for people 16 and older. Confirm to start your first sweep.',
  },
] as const;

export function OnboardingScreen({
  onComplete,
  startAtAge = false,
}: {
  onComplete: () => void;
  startAtAge?: boolean;
}) {
  const [step, setStep] = useState(startAtAge ? 2 : 0);
  const [confirmed16Plus, setConfirmed16Plus] = useState(true);
  const [saving, setSaving] = useState(false);
  const current = STEPS[step] ?? STEPS[0];
  const last = step === STEPS.length - 1;

  const finish = async () => {
    if (!confirmed16Plus || saving) {
      return;
    }
    setSaving(true);
    await saveOnboardingComplete();
    onComplete();
  };

  return (
    <Screen>
      <ScrollView
        testID="onboarding-screen"
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.brandRow}>
          <BrandLogo size={36} />
          <Text style={styles.brand}>SAFETEED</Text>
        </View>

        {step === 0 ? (
          <View style={styles.radarWrap}>
            <RadarSweep />
          </View>
        ) : null}

        <Text style={styles.kicker}>
          {step + 1} of {STEPS.length}
        </Text>
        <Title>{current.title}</Title>
        <Body>{current.body}</Body>

        {last ? (
          <View style={styles.ageBlock}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{checked: confirmed16Plus}}
              accessibilityLabel={CONSENT_LABEL}
              testID="consent-checkbox"
              onPress={() => setConfirmed16Plus(value => !value)}
              style={styles.checkboxRow}>
              <View
                style={[
                  styles.checkbox,
                  confirmed16Plus && styles.checkboxChecked,
                ]}>
                {confirmed16Plus ? <Text style={styles.checkmark}>✓</Text> : null}
              </View>
              <Text style={styles.checkboxLabel}>{CONSENT_LABEL}</Text>
            </Pressable>
            <Text style={styles.legal}>
              By continuing you agree to the{' '}
              <Text
                style={styles.link}
                onPress={() => Linking.openURL('https://safeteed.com/tos/')}>
                Terms of Service
              </Text>{' '}
              and{' '}
              <Text
                style={styles.link}
                onPress={() => Linking.openURL('https://safeteed.com/privacy/')}>
                Privacy Policy
              </Text>
              .
            </Text>
            {!confirmed16Plus ? (
              <Text testID="consent-blocked" style={styles.blocked}>
                Confirm you are 16 or older to use Safeteed.
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.actions}>
          <PrimaryButton
            hero
            title={last ? 'Get started' : 'Continue'}
            onPress={() => {
              if (last) {
                void finish();
                return;
              }
              setStep(currentStep => currentStep + 1);
            }}
            disabled={last && !confirmed16Plus}
            loading={saving}
          />
          {!last ? (
            <Pressable
              testID="onboarding-skip"
              accessibilityRole="button"
              accessibilityLabel="Skip"
              onPress={() => setStep(2)}
              style={styles.skip}>
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingTop: 8,
    paddingBottom: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  brand: {
    color: palette.accent,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 4,
  },
  radarWrap: {
    alignItems: 'center',
    marginBottom: 22,
    marginTop: 6,
  },
  kicker: {
    color: palette.accent,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  ageBlock: {
    marginTop: 22,
    backgroundColor: palette.panel,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 16,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: palette.text,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  checkboxChecked: {
    backgroundColor: palette.accent,
    borderColor: palette.accent,
  },
  checkmark: {
    color: '#07110f',
    fontSize: 18,
    fontWeight: '800',
  },
  checkboxLabel: {
    color: palette.text,
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  legal: {
    color: palette.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 10,
  },
  link: {
    color: palette.accent,
    fontWeight: '700',
  },
  blocked: {
    color: palette.warning,
    marginTop: 12,
    fontSize: 14,
    fontWeight: '600',
  },
  actions: {
    marginTop: 'auto',
    paddingTop: 24,
  },
  skip: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    color: palette.muted,
    fontSize: 16,
    fontWeight: '700',
  },
});
