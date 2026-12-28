import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {BrandLogo} from '../components/BrandLogo';
import {
  Body,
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
          <Text style={styles.bodyText}>
            Guided sweep: Wi-Fi, Bluetooth, lens and IR, then a physical check.
          </Text>
        </View>

        <View style={styles.cta}>
          <Pressable onPress={onStart} accessibilityRole="button" accessibilityLabel={HOME_START_LABEL} style={({pressed}) => [styles.startButton, pressed && styles.startPressed]}>
            <Text style={styles.startButtonText}>{HOME_START_LABEL}</Text>
          </Pressable>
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
            No phone can guarantee a room is camera-free.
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
    marginBottom: 20,
  },
  brand: {
    color: palette.accent,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 4,
  },
  hero: {
    marginBottom: 8,
  },
  startButton: {
    minHeight: 64,
    backgroundColor: palette.accent,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    paddingHorizontal: 20,
  },
  startButtonText: {
    fontSize: 19,
    fontWeight: '800',
    color: '#07110f',
    textAlign: 'center',
  },
  startPressed: {
    opacity: 0.85,
  },
  cta: {
    marginTop: 10,
    marginBottom: 16,
  },
  secondary: {
    marginTop: 12,
    paddingTop: 0,
    alignItems: 'center',
    gap: 2,
  },
  link: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    minHeight: 44,
  },
  settingsLink: {
    marginTop: 0,
  },
  linkText: {
    color: palette.accent,
    fontSize: 16,
    fontWeight: '600',
  },
  bodyText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 16,
    lineHeight: 22,
  },
  disclaimer: {
    color: palette.muted,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 14,
  },
});
