import React, {useEffect, useRef} from 'react';
import {Animated, Easing, StyleSheet, View} from 'react-native';

const TAP_DOWN_MS = 180;
const TAP_UP_MS = 260;
const RIPPLE_MS = 620;
const PAUSE_MS = 520;

/**
 * Animated tutorial pointer: a white cartoon hand with a dark outline whose
 * index finger gently taps toward the upper-left, with a soft expanding tap
 * ripple at the fingertip. Drawn with plain Views (react-native-svg is not a
 * dependency) and animated only with React Native's built-in Animated API
 * using the native driver. The overlay never receives touches.
 */
export function TapFingerHint({
  active = true,
  testID = 'tap-finger-hint',
}: {
  active?: boolean;
  testID?: string;
}) {
  const tap = useRef(new Animated.Value(0)).current;
  const ripple = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      return;
    }
    tap.setValue(0);
    ripple.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(tap, {
            toValue: 1,
            duration: TAP_DOWN_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(ripple, {
            toValue: 1,
            duration: RIPPLE_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(tap, {
          toValue: 0,
          duration: TAP_UP_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay(PAUSE_MS),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      tap.stopAnimation();
      ripple.stopAnimation();
    };
  }, [active, ripple, tap]);

  if (!active) {
    return null;
  }

  const handTransform = [
    {
      translateX: tap.interpolate({inputRange: [0, 1], outputRange: [0, -5]}),
    },
    {
      translateY: tap.interpolate({inputRange: [0, 1], outputRange: [0, -5]}),
    },
    {scale: tap.interpolate({inputRange: [0, 1], outputRange: [1, 0.92]})},
    {rotate: '-35deg'},
  ];

  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.root}>
      <Animated.View
        testID={`${testID}-ripple`}
        style={[
          styles.ripple,
          {
            opacity: ripple.interpolate({
              inputRange: [0, 0.15, 1],
              outputRange: [0, 0.85, 0],
            }),
            transform: [
              {
                scale: ripple.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.35, 1.7],
                }),
              },
            ],
          },
        ]}
      />
      <Animated.View style={[styles.hand, {transform: handTransform}]}>
        {/* Dark outline layer, drawn slightly larger behind the white fill. */}
        <View style={[styles.fingerOutline]} />
        <View style={[styles.palmOutline]} />
        <View style={[styles.thumbOutline]} />
        {/* White fill. */}
        <View style={styles.finger} />
        <View style={styles.palm} />
        <View style={styles.thumb} />
        {/* Knuckle lines separating the folded fingers. */}
        <View style={[styles.knuckle, styles.knuckleOne]} />
        <View style={[styles.knuckle, styles.knuckleTwo]} />
        <View style={[styles.knuckle, styles.knuckleThree]} />
      </Animated.View>
    </View>
  );
}

const OUTLINE = '#1b2a33';

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    width: 84,
    height: 104,
  },
  ripple: {
    position: 'absolute',
    top: 0,
    left: 4,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: 'rgba(56,227,209,0.95)',
    backgroundColor: 'rgba(56,227,209,0.18)',
  },
  hand: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 84,
    height: 104,
  },
  fingerOutline: {
    position: 'absolute',
    top: 10,
    left: 14,
    width: 18,
    height: 46,
    borderRadius: 9,
    backgroundColor: OUTLINE,
  },
  finger: {
    position: 'absolute',
    top: 12,
    left: 16,
    width: 14,
    height: 42,
    borderRadius: 7,
    backgroundColor: '#ffffff',
  },
  palmOutline: {
    position: 'absolute',
    top: 44,
    left: 12,
    width: 46,
    height: 44,
    borderRadius: 14,
    backgroundColor: OUTLINE,
  },
  palm: {
    position: 'absolute',
    top: 46,
    left: 14,
    width: 42,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  thumbOutline: {
    position: 'absolute',
    top: 52,
    left: 48,
    width: 24,
    height: 15,
    borderRadius: 8,
    backgroundColor: OUTLINE,
    transform: [{rotate: '-25deg'}],
  },
  thumb: {
    position: 'absolute',
    top: 54,
    left: 48,
    width: 20,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#ffffff',
    transform: [{rotate: '-25deg'}],
  },
  knuckle: {
    position: 'absolute',
    top: 58,
    width: 2,
    height: 16,
    borderRadius: 1,
    backgroundColor: 'rgba(27,42,51,0.55)',
  },
  knuckleOne: {left: 24},
  knuckleTwo: {left: 34},
  knuckleThree: {left: 44},
});
