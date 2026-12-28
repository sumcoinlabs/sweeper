import React, {useEffect, useRef, useState} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {BrandLogo} from '../components/BrandLogo';
import {TapFingerHint} from '../components/TapFingerHint';
import {
  Body,
  PrimaryButton,
  Screen,
  Title,
  palette,
} from '../components/ui';
import {loadFirstRunTutorialSeen} from '../services/firstRunTutorial';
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
  const [reduceMotion, setReduceMotion] = useState(false);
  const [firstRunSeen, setFirstRunSeen] = useState(true);
  const [hintVisible, setHintVisible] = useState(false);
  const entrance = useRef(new Animated.Value(0)).current;
  const breathAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotion,
    );
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadFirstRunTutorialSeen().then(seen => {
      if (!cancelled) {
        setFirstRunSeen(seen);
        if (!seen) {
          setHintVisible(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      entrance.setValue(1);
      return;
    }
    Animated.timing(entrance, {
      toValue: 1,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [reduceMotion]);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathAnim, {
          toValue: 1.02,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(breathAnim, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    );
    const id = setTimeout(() => loop.start(), 500);
    return () => {
      clearTimeout(id);
      loop.stop();
    };
  }, [reduceMotion]);

  const handleStart = () => {
    setHintVisible(false);
    onStart();
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Animated.View
          style={{
            opacity: entrance,
            transform: [
              {
                translateY: entrance.interpolate({
                  inputRange: [0, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
          }}>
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
        </Animated.View>

        <View style={styles.cta}>
          <Animated.View style={{transform: [{scale: breathAnim}]}}>
            <PrimaryButton hero title={HOME_START_LABEL} onPress={handleStart} />
            {hintVisible && (
              <View pointerEvents="none" style={styles.fingerHint}>
                <TapFingerHint active={true} />
              </View>
            )}
          </Animated.View>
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

  cta: {
    marginTop: 10,
    marginBottom: 16,
    position: 'relative',
  },
  fingerHint: {
    position: 'absolute',
    right: -36,
    bottom: -68,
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
