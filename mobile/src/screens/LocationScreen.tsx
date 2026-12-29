import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Linking, Platform, ScrollView, StyleSheet, Text, View} from 'react-native';
import {
  Body,
  Card,
  PrimaryButton,
  Screen,
  SecondaryButton,
  Subtitle,
  Title,
  palette,
} from '../components/ui';
import {
  detectLocation,
  MAX_SWEEP_ACCURACY_METERS,
  type LocationProgress,
} from '../services/location';
import {
  accuracyRequirementLabel,
  formatAccuracyDistance,
  locationLockLabel,
} from '../services/accuracyDisplay';
import type {LocationInfo} from '../types';

export function LocationScreen({
  initial,
  onContinue,
  onBack,
  modeSwitcher,
}: {
  initial: LocationInfo | null;
  onContinue: (location: LocationInfo) => void;
  onBack: () => void;
  /** Guided / Quick mode switcher rendered above the step content. */
  modeSwitcher?: ReactNode;
}) {
  const [location, setLocation] = useState<LocationInfo | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [refining, setRefining] = useState(false);
  const [liveFix, setLiveFix] = useState<LocationProgress | null>(null);
  const [error, setError] = useState('');
  const mountedRef = useRef(false);
  const latestRequestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const area = useMemo(() => {
    if (!location) return '';
    return [
      location.locality,
      location.administrativeArea,
      location.country,
    ]
      .filter(Boolean)
      .join(', ');
  }, [location]);

  const accurate =
    !!location &&
    Number.isFinite(location.accuracy) &&
    (location.accuracy ?? Infinity) <= MAX_SWEEP_ACCURACY_METERS &&
    (location.accuracy ?? -1) >= 0;

  const settingsHelpful = !!error && /permission|access is not available|accuracy/i.test(error);

  const capture = async () => {
    setLoading(true);
    setRefining(false);
    setLiveFix(null);
    setError('');
    setLocation(null);
    latestRequestIdRef.current += 1;
    const requestId = latestRequestIdRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const found = await detectLocation(controller.signal, progress => {
        if (!mountedRef.current || requestId !== latestRequestIdRef.current) {
          return;
        }
        setLiveFix(progress);
        setRefining(true);
        setLoading(false);
      });
      if (!mountedRef.current || requestId !== latestRequestIdRef.current) return;
      setLocation({...found, name: '', address: ''});
    } catch (e) {
      if (!mountedRef.current || requestId !== latestRequestIdRef.current) return;
      setError(e instanceof Error ? e.message : 'Unable to get your location.');
    } finally {
      if (!mountedRef.current || requestId !== latestRequestIdRef.current) return;
      setLoading(false);
      setRefining(false);
    }
  };

  useEffect(() => {
    if (!initial) {
      void capture();
    }
    // Capture only when the user enters this step for the first time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        {modeSwitcher}
        <View>
          <Title>Confirm your location</Title>
          <Body>
            We need a precise GPS fix for this property.
          </Body>
        </View>

        {loading ? (
          <Card style={styles.statusCard}>
            <Subtitle>Acquiring precise GPS…</Subtitle>
            <Body>
              Allow location and keep Precise Location on.
            </Body>
          </Card>
        ) : null}

        {refining && liveFix ? (
          <Card style={styles.statusCard}>
            <Subtitle>Refining location</Subtitle>
            <Body>
              {`Best so far · ${formatAccuracyDistance(liveFix.accuracy)}. Safeteed keeps watching for a tighter fix.`}
            </Body>
          </Card>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>GPS required</Text>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {settingsHelpful && (
          <SecondaryButton title="Open Settings" onPress={() => { void Linking.openSettings(); }} />
        )}

        {location ? (
          <Card style={styles.locationCard}>
            <View style={styles.locationHeader}>
              <Subtitle>GPS locked</Subtitle>
              <Text style={accurate ? styles.ready : styles.notReady}>
                {accurate ? 'READY' : 'NEEDS BETTER FIX'}
              </Text>
            </View>
            {area ? <Text style={styles.area}>{area}</Text> : null}
            <Text style={styles.coords}>
              {locationLockLabel(location.accuracy, accurate)}
            </Text>
            {!accurate && (
              <Body>
                {accuracyRequirementLabel(MAX_SWEEP_ACCURACY_METERS)}
              </Body>
            )}
            {!accurate && (
              <Body>
                {Platform.OS === 'ios'
                  ? 'Precise Location may be off. Turn it on in Settings, then refresh GPS.'
                  : 'Precise location may be off. Allow it in Settings, then refresh GPS.'}
              </Body>
            )}
            {!accurate && (
              <SecondaryButton title="Open Settings" onPress={() => { void Linking.openSettings(); }} />
            )}
          </Card>
        ) : null}

        <View style={styles.actions}>
          <PrimaryButton
            title="CONTINUE"
            onPress={() => location && accurate && onContinue(location)}
            disabled={!accurate || loading || refining}
          />
          <SecondaryButton
            title={location ? 'Refresh GPS' : 'Try GPS again'}
            onPress={capture}
          />
          <SecondaryButton title="Back" onPress={onBack} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {flexGrow: 1, paddingTop: 10, paddingBottom: 12},
  statusCard: {marginTop: 18},
  errorBox: {
    backgroundColor: '#F8EBE8',
    borderColor: '#E4C4BE',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginTop: 18,
  },
  errorTitle: {
    color: palette.danger,
    fontWeight: '800',
    fontSize: 14,
    marginBottom: 4,
  },
  errorText: {color: '#B42318', fontSize: 13, lineHeight: 19},
  locationCard: {marginTop: 18},
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  ready: {
    color: palette.accent,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1,
  },
  notReady: {
    color: palette.warning,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  area: {
    color: palette.text,
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
  },
  coords: {color: palette.muted, fontSize: 14, marginBottom: 5},
  actions: {marginTop: 'auto', paddingTop: 18},
});
