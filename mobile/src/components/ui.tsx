import React, {type PropsWithChildren} from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

export const palette = {
  bg: '#F6F4EF',
  panel: '#FFFFFF',
  panel2: '#EEEAE3',
  text: '#141414',
  muted: '#5C5852',
  accent: '#0F7A4A',
  warning: '#A15C07',
  danger: '#B42318',
  border: '#E4DDD2',
  onAccent: '#FFFFFF',
};

export function Screen({children}: PropsWithChildren) {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'right', 'bottom', 'left']}>
      <View style={styles.screen}>{children}</View>
    </SafeAreaView>
  );
}

export function Card({children, style}: PropsWithChildren<{style?: StyleProp<ViewStyle>}>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({children}: PropsWithChildren) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Subtitle({children}: PropsWithChildren) {
  return <Text style={styles.subtitle}>{children}</Text>;
}

export function Body({children}: PropsWithChildren) {
  return <Text style={styles.body}>{children}</Text>;
}

export function PrimaryButton({
  title,
  onPress,
  disabled = false,
  loading = false,
  hero = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  hero?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{disabled: disabled || loading, busy: loading}}
      disabled={disabled || loading}
      onPress={onPress}
      style={({pressed}) => [
        styles.primaryButton,
        hero && styles.primaryButtonHero,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {loading ? <ActivityIndicator color={palette.onAccent} /> : <Text style={[styles.primaryButtonText, hero && styles.primaryButtonTextHero]}>{title}</Text>}
    </Pressable>
  );
}

export function SecondaryButton({title, onPress}: {title: string; onPress: () => void}) {
  return (
    <Pressable onPress={onPress} style={({pressed}) => [styles.secondaryButton, pressed && styles.pressed]}>
      <Text style={styles.secondaryButtonText}>{title}</Text>
    </Pressable>
  );
}

export function RiskPill({score, label}: {score: number; label: string}) {
  const style = score >= 50 ? styles.riskHigh : score >= 25 ? styles.riskMedium : score >= 10 ? styles.riskLow : styles.riskClean;
  return (
    <View style={[styles.riskPill, style]}>
      <Text style={styles.riskText}>{label} · {score}/100</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {flex: 1, backgroundColor: palette.bg},
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    backgroundColor: palette.bg,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  card: {
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
  },
  title: {fontSize: 30, lineHeight: 36, fontWeight: '800', color: palette.text, marginBottom: 10},
  subtitle: {fontSize: 18, lineHeight: 24, fontWeight: '700', color: palette.text, marginBottom: 8},
  body: {fontSize: 15, lineHeight: 22, color: palette.muted},
  primaryButton: {
    minHeight: 56,
    backgroundColor: palette.accent,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 14,
  },
  primaryButtonText: {fontSize: 16, fontWeight: '800', color: palette.onAccent},
  primaryButtonHero: {
    minHeight: 64,
    borderRadius: 18,
    alignSelf: 'stretch',
  },
  primaryButtonTextHero: {
    fontSize: 19,
    fontWeight: '800',
  },
  secondaryButton: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 10,
  },
  secondaryButtonText: {fontSize: 15, fontWeight: '700', color: palette.text},
  pressed: {opacity: 0.8},
  disabled: {opacity: 0.42},
  riskPill: {alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 7, paddingHorizontal: 11, marginVertical: 6},
  riskText: {fontSize: 12, fontWeight: '900', color: '#07110f'},
  riskClean: {backgroundColor: palette.accent},
  riskLow: {backgroundColor: '#b7d87a'},
  riskMedium: {backgroundColor: palette.warning},
  riskHigh: {backgroundColor: palette.danger},
});
