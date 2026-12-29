import React from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import { Screen, Title, palette } from '../components/ui';
import { clearLocalDeviceData } from '../services/localData';

export function AccountSettings({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();

  const handleClearDeviceData = () => {
    Alert.alert(
      'Clear my sweep history on this phone?',
      'This removes past sweeps, photos, and the anonymous ID stored on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await clearLocalDeviceData();
            Alert.alert('Data cleared from this device.');
          },
        },
      ]
    );
  };

  return (
    <Screen>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 16 + insets.bottom }]}
      >
        <View style={styles.topBar}>
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            style={({pressed}) => [styles.backButton, pressed && styles.pressed]}
          >
            <Text style={styles.backButtonText}>‹ Back</Text>
          </Pressable>
        </View>
        <Title>Account & data</Title>

        <Pressable
          onPress={handleClearDeviceData}
          accessibilityRole="button"
          accessibilityLabel="Clear my sweep history on this phone"
          style={({pressed}) => [styles.clearButton, pressed && styles.pressed]}
        >
          <Text style={styles.clearButtonText}>Clear my sweep history on this phone</Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  backButtonText: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  clearButton: {
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: palette.danger,
    backgroundColor: 'rgba(255,107,107,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 24,
  },
  clearButtonText: {
    color: '#ff8a8a',
    fontSize: 15,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 16,
    gap: 20,
  },
});
