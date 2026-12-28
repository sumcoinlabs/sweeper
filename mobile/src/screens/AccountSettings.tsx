import React from 'react';
import {Alert, Pressable, ScrollView, Share, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import { Card, Body, PrimaryButton, SecondaryButton, Screen, Title, Subtitle, palette } from '../components/ui';
import { clearLocalDeviceData, buildLocalDataExport } from '../services/localData';

export function AccountSettings({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const handleExport = async () => {
    try {
      const json = await buildLocalDataExport();
      if (typeof Share !== 'undefined') {
        await Share.share({ message: json });
      } else {
        Alert.alert('Export', json);
      }
    } catch (err) {
      Alert.alert('Export failed', String(err));
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete account?',
      'This permanently deletes your Safeteed account, sign-in sessions, and subscription records. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Account deletion needs you to be signed in. The Safeteed app does not support account sign-in yet. You can clear the data stored on this device below.'
            );
          },
        },
      ]
    );
  };

  const handleClearDeviceData = () => {
    Alert.alert(
      'Clear data on this device?',
      '',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          onPress: async () => {
            await clearLocalDeviceData();
            Alert.alert('Data stored on this device has been cleared.');
          },
        },
      ]
    );
  };

  return (
    <Screen>
      <ScrollView style={styles.container} contentContainerStyle={[styles.scrollContent, { paddingBottom: 16 + insets.bottom }]}>
        <View style={styles.topBar}>
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            style={({pressed}) => [styles.backButton, pressed && styles.pressed]}>
            <Text style={styles.backButtonText}>‹ Back</Text>
          </Pressable>
        </View>
        <Title>Account & data</Title>

        <Card>
          <Subtitle>Export My Data</Subtitle>
          <Body>Tap to export your local data (device ID, consent, scan log) as JSON.</Body>
          <PrimaryButton title="Export My Data" onPress={handleExport} />
          <Body>To export data from a signed-in Safeteed account, sign in on the Safeteed website; account export is available there.</Body>
        </Card>

        <Card>
          <Subtitle>Delete Account</Subtitle>
          <Body>Delete your Safeteed account, sign-in sessions, and subscription records permanently.</Body>
          <DestructiveButton title="Delete Account" onPress={handleDeleteAccount} />
        </Card>

        <Card>
          <Subtitle>Forget This Device & Clear History</Subtitle>
          <Body>Clear all local data stored on this device.</Body>
          <DestructiveButton title="Forget This Device & Clear History" onPress={handleClearDeviceData} />
        </Card>

        <View style={styles.backRow}>
          <SecondaryButton title="Back" onPress={onBack} />
        </View>
      </ScrollView>
    </Screen>
  );
}

function DestructiveButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({pressed}) => [styles.destructiveButton, pressed && styles.pressed]}>
      <Text style={styles.destructiveButtonText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
    paddingHorizontal: 16,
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
  destructiveButton: {
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: palette.danger,
    backgroundColor: 'rgba(255,107,107,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 10,
  },
  destructiveButtonText: {
    color: '#ff8a8a',
    fontSize: 15,
    fontWeight: '800',
  },
  scrollContent: {
    padding: 16,
    gap: 20,
  },
  backRow: {
    marginTop: 16,
  },
});
