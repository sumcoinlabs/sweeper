import React, {useEffect, useRef, useState} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BrandLogo} from './BrandLogo';
import {TapFingerHint} from './TapFingerHint';
import {
  TUTORIAL_STEPS,
  TUTORIAL_STEP_COUNT,
  isLastTutorialStep,
  loadFirstRunTutorialSeen,
  markFirstRunTutorialSeen,
  tutorialAction,
} from '../services/firstRunTutorial';

const STEPS = TUTORIAL_STEPS;

/**
 * Three-step first-launch tutorial. Shown only until the user taps Skip or
 * Got it; completion is stored on-device so it never shows automatically again.
 * Animations use React Native's built-in Animated API only.
 */
export function FirstRunTutorial({replayKey = 0}: {replayKey?: number}) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const overlay = useRef(new Animated.Value(0)).current;
  const entrance = useRef(new Animated.Value(0)).current;
  const stepAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!cancelled) setReduceMotion(value);
    });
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
      if (!cancelled && !seen) {
        setVisible(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Replay from the home screen's "How Sweeper works" link.
  useEffect(() => {
    if (replayKey > 0) {
      setStep(0);
      setVisible(true);
    }
  }, [replayKey]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    if (reduceMotion) {
      overlay.setValue(1);
      entrance.setValue(1);
      return;
    }
    Animated.parallel([
      Animated.timing(overlay, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(entrance, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [entrance, overlay, reduceMotion, visible]);

  const dismiss = () => {
    markFirstRunTutorialSeen();
    if (reduceMotion) {
      setVisible(false);
      return;
    }
    Animated.parallel([
      Animated.timing(overlay, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(entrance, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => setVisible(false));
  };

  const advance = (action: 'skip' | 'next') => {
    const result = tutorialAction(action, step);
    if (result.finished) {
      dismiss();
      return;
    }
    if (reduceMotion) {
      setStep(result.step);
      return;
    }
    Animated.timing(stepAnim, {
      toValue: 0,
      duration: 140,
      useNativeDriver: true,
    }).start(() => {
      setStep(result.step);
      stepAnim.setValue(0);
      Animated.timing(stepAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
  };

  if (!visible) {
    return null;
  }

  const current = STEPS[step] ?? STEPS[0];
  const last = isLastTutorialStep(step);

  return (
    <Animated.View
      accessibilityViewIsModal
      style={[
        styles.overlay,
        {
          opacity: overlay,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 16,
        },
      ]}>
      <Animated.View
        style={[
          styles.card,
          {
            opacity: entrance,
            transform: [
              {
                translateY: entrance.interpolate({
                  inputRange: [0, 1],
                  outputRange: [28, 0],
                }),
              },
            ],
          },
        ]}>
        <BrandLogo size={64} />
        <Text style={styles.stepLabel}>
          STEP {step + 1} OF {TUTORIAL_STEP_COUNT}
        </Text>

        <Animated.View
          style={{
            opacity: stepAnim,
            transform: [
              {
                translateX: stepAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [18, 0],
                }),
              },
            ],
          }}>
          <Text style={styles.title}>{current.title}</Text>
          {current.body.map(line => (
            <Text key={line} style={styles.body}>
              {line}
            </Text>
          ))}
        </Animated.View>

        <View style={styles.dots}>
          {STEPS.map((item, index) => (
            <View
              key={item.title}
              style={[styles.dot, index === step && styles.dotActive]}
            />
          ))}
        </View>

        <View style={styles.buttonRow}>
          <Pressable
            onPress={() => advance('skip')}
            accessibilityRole="button"
            accessibilityLabel="Skip tutorial"
            hitSlop={8}
            style={styles.skipButton}>
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
          <View style={styles.nextAnchor}>
            <Pressable
              onPress={() => advance('next')}
              accessibilityRole="button"
              style={styles.nextButton}>
              <Text style={styles.nextText}>{last ? 'Got it' : 'Next'}</Text>
            </Pressable>
            <View pointerEvents="none" style={styles.tapHint}>
              <TapFingerHint active={visible && !reduceMotion} />
            </View>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: -2,
    bottom: 0,
    zIndex: 100,
    elevation: 100,
    backgroundColor: 'rgba(3,8,14,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(56,227,209,0.35)',
    backgroundColor: '#091d2a',
    padding: 22,
    alignItems: 'center',
  },
  stepLabel: {
    color: '#38e3d1',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.4,
    marginTop: 14,
    marginBottom: 6,
  },
  title: {
    color: '#f0f8fb',
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 10,
  },
  body: {
    color: '#c3d3dc',
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 8,
  },
  dots: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 10,
    marginBottom: 18,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#34505e',
  },
  dotActive: {
    backgroundColor: '#38e3d1',
    width: 20,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  skipButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  skipText: {
    color: '#9bb4c0',
    fontSize: 15,
    fontWeight: '700',
  },
  // Places the tapping finger below-right of Next / Got it, fingertip aimed at it.
  tapHint: {
    position: 'absolute',
    right: -40,
    bottom: -74,
  },
  nextAnchor: {
    position: 'relative',
    minHeight: 44,
    minWidth: 110,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextButton: {
    minHeight: 44,
    minWidth: 110,
    borderRadius: 999,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#38e3d1',
  },
  nextText: {
    color: '#03141a',
    fontSize: 15,
    fontWeight: '900',
  },
});
