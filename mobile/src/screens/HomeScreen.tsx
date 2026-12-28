import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {BrandLogo} from '../components/BrandLogo';
import {
  Body,
  PrimaryButton,
  Screen,
  Title,
  palette,
} from '../components/ui';
import {HOME_START_LABEL} from '../services/sweepFlow';

/**
 * Single-entry home screen: one unmistakable "Start Sweep" button.
 * Switching between the Guided Room Sweep and the Quick Camera Check happens
 * inside the sweep with the mode switcher, so home stays uncluttered.
 */
export function HomeScreen({
  onStart,
  onReplayTutorial,
  onOpenSettings,
}: {
  onStart: () => void;
  onReplayTutorial: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.brandRow}>
          <BrandLogo size={44} />
          <Text style={styles.brand}>SAFETEED</Text>
        </View>

        <View style={styles.hero}>
          <Title>Check a room for signs of hidden surveillance.</Title>
          <Body>
            One tap starts a guided sweep: Wi-Fi, Bluetooth, camera lens and
            IR, then a quick physical check. You can switch to a quick camera
            check anytime during the sweep.
          </Body>
        </View>

        <View style={styles.cta}>
          <PrimaryButton title={HOME_START_LABEL} onPress={onStart} />
        </View>

        <View style={styles.secondary}>
          <Pressable
            onPress={onReplayTutorial}
            accessibilityRole="button"
            accessibilityLabel="How Safeteed works"
            hitSlop={10}
            style={styles.link}>
            <Text style={styles.linkText}>How Safeteed works</Text>
          </Pressable>
          {onOpenSettings && (
            <Pressable
              onPress={onOpenSettings}
              accessibilityRole="button"
              accessibilityLabel="Account & data"
              hitSlop={10}
              style={[styles.link, styles.settingsLink]}>
              <Text style={styles.linkText}>Account & data</Text>
            </Pressable>
          )}
          <Text style={styles.disclaimer}>
            No phone-only detector can guarantee a room is camera-free. Safeteed
            highlights evidence worth inspecting instead of making automatic
            accusations.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingTop: 10,
    paddingBottom: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 28,
  },
  brand: {
    color: palette.accent,
    fontWeight: '900',
    letterSpacing: 4,
  },
  hero: {
    marginBottom: 8,
  },
  cta: {
    marginTop: 10,
  },
  secondary: {
    marginTop: 'auto',
    paddingTop: 24,
    alignItems: 'center',
    gap: 14,
  },
  link: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  settingsLink: {
    marginTop: 4,
  },
  linkText: {
    color: palette.muted,
    fontSize: 14,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  disclaimer: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 14,
  },
});
