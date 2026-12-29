import React, {useEffect, useRef} from 'react';
import {
  Animated,
  Image,
  StyleSheet,
  type ImageStyle,
  type StyleProp,
} from 'react-native';

const logo = require('../assets/sweeper-logo.png');

/** Sweeper logo with a subtle fade + gentle scale-in entrance (built-in Animated). */
export function BrandLogo({
  size = 36,
  style,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.86)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        friction: 7,
        tension: 70,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, scale]);

  return (
    <Animated.View style={{opacity, transform: [{scale}]}}>
      <Image
        source={logo}
        resizeMode="contain"
        accessibilityLabel="Safeteed logo"
        style={[
          styles.image,
          {
            width: size,
            height: size,
            borderRadius: Math.round(size * 0.22),
          },
          style,
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  image: {
    backgroundColor: '#F6F4EF',
  },
});
