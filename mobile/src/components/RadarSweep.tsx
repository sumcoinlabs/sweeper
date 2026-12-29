import React, {useEffect, useRef} from 'react';
import {AccessibilityInfo, Animated, Easing, StyleSheet, View} from 'react-native';
import {BrandLogo} from './BrandLogo';
import {palette} from './ui';

const SIZE = 228;
const SWEEP = 8;

/**
 * Radar-style sweep inspired by the Safeteed site: concentric rings, a rotating
 * beam, and the app mark in the core. Built with React Native Animated only.
 */
export function RadarSweep({size = SIZE}: {size?: number}) {
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    let loop: Animated.CompositeAnimation | null = null;
    let pulseLoop: Animated.CompositeAnimation | null = null;

    const start = (reduceMotion: boolean) => {
      if (cancelled) {
        return;
      }
      if (reduceMotion) {
        spin.setValue(0.12);
        pulse.setValue(0.4);
        return;
      }
      loop = Animated.loop(
        Animated.timing(spin, {
          toValue: 1,
          duration: 8000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1,
            duration: 1400,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 0,
            duration: 1400,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      pulseLoop.start();
    };

    AccessibilityInfo.isReduceMotionEnabled().then(start);
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      start,
    );
    return () => {
      cancelled = true;
      loop?.stop();
      pulseLoop?.stop();
      sub.remove();
    };
  }, [pulse, spin]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const ringScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.06],
  });
  const ringOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.7],
  });

  const ring = (diameter: number, opacity: number) => (
    <View
      key={diameter}
      style={[
        styles.ring,
        {
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          opacity,
        },
      ]}
    />
  );

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.stage, {width: size, height: size, borderRadius: size / 2}]}>
      <Animated.View
        style={[
          styles.pulseRing,
          {
            width: size - 8,
            height: size - 8,
            borderRadius: (size - 8) / 2,
            opacity: ringOpacity,
            transform: [{scale: ringScale}],
          },
        ]}
      />
      {ring(size * 0.78, 0.28)}
      {ring(size * 0.54, 0.34)}
      {ring(size * 0.32, 0.4)}
      <View style={[styles.crossH, {width: size * 0.78}]} />
      <View style={[styles.crossV, {height: size * 0.78}]} />
      <Animated.View
        style={[
          styles.sweepWrap,
          {width: size, height: size, transform: [{rotate}]},
        ]}>
        <View
          style={[
            styles.beam,
            {
              height: size / 2 - 10,
              top: 10,
            },
          ]}
        />
        <View
          style={[
            styles.trail,
            {
              width: size * 0.42,
              height: size * 0.42,
              borderTopRightRadius: size * 0.42,
              top: size * 0.08,
              left: size * 0.5,
            },
          ]}
        />
      </Animated.View>
      <View style={styles.blipOne} />
      <View style={styles.blipTwo} />
      <View style={styles.core}>
        <BrandLogo size={64} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.panel,
    overflow: 'hidden',
  },
  pulseRing: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: palette.accent,
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: palette.border,
  },
  crossH: {
    position: 'absolute',
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.border,
  },
  crossV: {
    position: 'absolute',
    width: StyleSheet.hairlineWidth,
    backgroundColor: palette.border,
  },
  sweepWrap: {
    position: 'absolute',
    alignItems: 'center',
  },
  beam: {
    position: 'absolute',
    width: SWEEP / 4,
    backgroundColor: palette.accent,
    opacity: 0.9,
    borderRadius: 2,
  },
  trail: {
    position: 'absolute',
    backgroundColor: palette.accent,
    opacity: 0.16,
  },
  blipOne: {
    position: 'absolute',
    top: 46,
    right: 58,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: palette.accent,
  },
  blipTwo: {
    position: 'absolute',
    bottom: 62,
    left: 54,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: palette.muted,
    opacity: 0.7,
  },
  core: {
    width: 86,
    height: 86,
    borderRadius: 43,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.bg,
    borderWidth: 1,
    borderColor: palette.border,
  },
});
