import React from 'react';
import {Alert, ScrollView, Share, StyleSheet, View} from 'react-native';
import { Card, Body, PrimaryButton, SecondaryButton, Screen, Title, palette } from '../components/ui';
import { clearLocalDeviceData, buildLocalDataExport } from '../services/localData';

export function AccountSettings({ onBack }: { onBack: () => void }) {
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
      <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent}>
        <Title>Account & data</Title>

        <Card>
          <Title>Export My Data</Title>
          <Body>Tap to export your local data (device ID, consent, scan log) as JSON.</Body>
          <PrimaryButton title="Export My Data" onPress={handleExport} />
          <Body>To export data from a signed-in Safeteed account, sign in on the Safeteed website; account export is available there.</Body>
        </Card>

        <Card>
          <Title>Delete Account</Title>
          <Body>Delete your Safeteed account, sign-in sessions, and subscription records permanently.</Body>
          <SecondaryButton title="Delete Account" onPress={handleDeleteAccount} />
        </Card>

        <Card>
          <Title>Forget This Device & Clear History</Title>
          <Body>Clear all local data stored on this device.</Body>
          <SecondaryButton title="Forget This Device & Clear History" onPress={handleClearDeviceData} />
        </Card>

        <View style={styles.backRow}>
          <SecondaryButton title="Back" onPress={onBack} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.panel,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  backRow: {
    marginTop: 16,
  },
});
