import React from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import { Screen, Title } from '../components/ui';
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

        <View style={styles.card}>
          <Pressable
            onPress={handleClearDeviceData}
            accessibilityRole="button"
            accessibilityLabel="Clear my sweep history on this phone"
            style={({pressed}) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Clear my sweep history on this phone</Text>
          </Pressable>
          <Text style={styles.cardExplanation}>
            Removes past sweeps, photos, and the anonymous ID from this device.
          </Text>
        </View>

        <Pressable
          onPress={() => Alert.alert('Export my data', 'Coming soon.')}
          accessibilityRole="button"
          accessibilityLabel="Export my data"
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>Export my data</Text>
        </Pressable>

        <Pressable
          onPress={() => Alert.alert('Delete account', 'Coming soon.')}
          accessibilityRole="button"
          accessibilityLabel="Delete account"
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>Delete account</Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F6F4EF',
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
    borderColor: '#D1D1D1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  backButtonText: {
    color: '#333333',
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  scrollContent: {
    padding: 16,
    gap: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    gap: 12,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#0F7A4A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  cardExplanation: {
    color: '#555555',
    fontSize: 14,
    lineHeight: 20,
  },
  secondaryButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: '#0F7A4A',
    fontSize: 15,
    fontWeight: '600',
  },
});
