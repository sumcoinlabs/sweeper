import React, {useCallback, useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View, Linking} from 'react-native';
import {palette} from './ui';
import {Dirs, FileSystem} from 'react-native-file-access';

export const CONSENT_LABEL = 'I am 16 or older';

const CONSENT_FILE = Dirs.DocumentDir + '/safeteed-consent.json';

interface ConsentData {
  confirmed16Plus: boolean;
}

export async function loadConsent(): Promise<boolean> {
  try {
    const exists = await FileSystem.exists(CONSENT_FILE);
    if (!exists) {
      return true;
    }
    const raw = await FileSystem.readFile(CONSENT_FILE, 'utf8');
    const data: ConsentData = JSON.parse(raw);
    return typeof data?.confirmed16Plus === 'boolean' ? data.confirmed16Plus : true;
  } catch {
    return true;
  }
}

export async function saveConsent(value: boolean): Promise<void> {
  try {
    await FileSystem.writeFile(CONSENT_FILE, JSON.stringify({confirmed16Plus: value}), 'utf8');
  } catch {
    // Ignore write errors
  }
}

export function useConsent() {
  const [confirmed16Plus, setConfirmed16PlusState] = useState(true);

  useEffect(() => {
    loadConsent().then(saved => {
      setConfirmed16PlusState(saved);
    });
  }, []);

  const setConfirmed16Plus = useCallback((value: boolean) => {
    setConfirmed16PlusState(value);
    saveConsent(value);
  }, []);

  return {confirmed16Plus, setConfirmed16Plus};
}

export function ConsentGate({
  confirmed16Plus,
  onChange,
}: {
  confirmed16Plus: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{checked: confirmed16Plus}}
        accessibilityLabel={CONSENT_LABEL}
        testID="consent-checkbox"
        onPress={() => onChange(!confirmed16Plus)}
        style={styles.pressable}
      >
        <View style={styles.checkboxContainer}>
          {confirmed16Plus ? (
            <Text style={styles.checkmark}>✓</Text>
          ) : (
            <View style={styles.emptyCheckbox} />
          )}
        </View>
        <Text style={styles.label}>{CONSENT_LABEL}</Text>
      </Pressable>
      <Text testID="consent-helper" style={styles.helper}>Required to submit reports. You can still scan.</Text>
      <View style={styles.linksContainer}>
        <Text style={styles.linkText}>
          <Text
            style={styles.link}
            onPress={() => Linking.openURL('https://safeteed.com/tos/')}
          >
            Terms of Service
          </Text>
        </Text>
        <Text style={styles.linkText}>
          <Text
            style={styles.link}
            onPress={() => Linking.openURL('https://safeteed.com/privacy/')}
          >
            Privacy Policy
          </Text>
        </Text>
      </View>
      {!confirmed16Plus && (
        <Text testID="consent-blocked" style={styles.blockedMessage}>
          Check "I am 16 or older" to submit reports.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: palette.panel,
    borderRadius: 12,
    padding: 12,
    marginVertical: 4,
  },
  pressable: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    flexShrink: 1,
  },
  checkboxContainer: {
    width: 28,
    height: 28,
    borderWidth: 2,
    borderColor: palette.text,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    backgroundColor: palette.panel,
  },
  emptyCheckbox: {
    width: 20,
    height: 20,
  },
  checkmark: {
    color: palette.text,
    fontSize: 20,
    fontWeight: 'bold',
  },
  label: {
    color: palette.text,
    fontSize: 16,
    flexShrink: 1,
  },
  helper: {
    color: palette.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  linksContainer: {
    flexDirection: 'row',
    marginTop: 8,
    flexWrap: 'wrap',
  },
  linkText: {
    marginRight: 12,
    marginBottom: 4,
  },
  link: {
    color: palette.accent,
  },
  blockedMessage: {
    color: palette.accent,
    marginTop: 12,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
});
