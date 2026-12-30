import type {ReactNode} from 'react';
import React, {useMemo, useState} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Body,
  Card,
  PrimaryButton,
  Screen,
  SecondaryButton,
  Title,
  palette,
} from '../components/ui';
import {ScanPulse} from '../components/ScanVisual';
import {scanLocalNetwork} from '../services/networkScanner';
import type {NetworkAssessment, NetworkDevice} from '../types';
import {
  classifyNetworkConfidence,
  explainNetworkScanFailure,
} from '../services/cameraClassification';

function assessmentFor(device: NetworkDevice): NetworkAssessment {
  if (device.assessment) return device.assessment;

  const confirmedRtsp = device.fingerprints?.some(
    fingerprint =>
      fingerprint.protocol === 'rtsp' &&
      fingerprint.confirmed,
  );

  if (confirmedRtsp) {
    return {
      category: 'network_video',
      evidenceLevel: 'strong',
      userTitle: 'Possible IP camera or video recorder',
      userSummary:
        'This device responded to a standard network video-streaming protocol. That is strong evidence of network video equipment, but Wi-Fi alone cannot tell whether it is hidden or improperly placed.',
      backendReview: true,
      networkOnlyThreatEligible: false,
      evidenceCodes: ['RTSP_CONFIRMED'],
    };
  }

  return {
    category: 'other',
    evidenceLevel: 'none',
    userTitle: 'Other network device',
    userSummary:
      'Safeteed found this device but did not find camera-specific evidence.',
    backendReview: false,
    networkOnlyThreatEligible: false,
    evidenceCodes: [],
  };
}

function flaggedHeadline(count: number): string {
  if (count === 1) {
    return '1 device is worth a closer look';
  }
  return `${count} devices are worth a closer look`;
}

function deviceName(device: NetworkDevice): string {
  // Fallback to IP if hostname and manufacturer are unavailable
  return device.hostname || device.onvif?.details?.manufacturer || device.ip;
}

export function NetworkScreen({
  initial,
  onContinue,
  onBack,
  modeSwitcher,
}: {
  initial: NetworkDevice[];
  onContinue: (devices: NetworkDevice[]) => void;
  onBack: () => void;
  modeSwitcher?: ReactNode;
}) {
  const [devices, setDevices] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [liveCount, setLiveCount] = useState(0);
  const [error, setError] = useState('');
  const [attempted, setAttempted] = useState(initial.length > 0);
  const [openIp, setOpenIp] = useState<string | null>(null);

  const cautions = useMemo(
    () => devices.filter(device => assessmentFor(device).backendReview),
    [devices],
  );

  const scan = async () => {
    setLoading(true);
    setAttempted(true);
    setError('');
    setOpenIp(null);
    setScanProgress(0.05);
    setLiveCount(0);
    setProgressText('Looking for devices on this Wi-Fi…');

    try {
      const results = await scanLocalNetwork(p => {
        if (p.phase === 'icmp') {
          setLiveCount(Math.max(p.foundHosts, p.foundServices));
          setScanProgress(p.completed ? 0.28 : 0.08);
          setProgressText('Looking for devices on this Wi-Fi…');
        } else if (p.phase === 'tcp') {
          setLiveCount(p.foundHosts);
          const ratio = p.total > 0 ? p.completed / p.total : 0;
          setScanProgress(0.3 + ratio * 0.48);
          setProgressText('Checking for camera services…');
        } else if (p.phase === 'fingerprint') {
          const ratio = p.total > 0 ? p.completed / p.total : 0;
          setScanProgress(0.8 + ratio * 0.19);
          setProgressText('Confirming what those services are…');
        }
      });

      setDevices(results);
      setScanProgress(1);
      setProgressText('');
    } catch (e) {
      setDevices([]);
      setProgressText('');
      setError(
        explainNetworkScanFailure(e instanceof Error ? e.message : String(e)),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        {modeSwitcher}
        <Text style={styles.journey}>Step 1 of 4 · Wi-Fi</Text>
        <Title>Wi-Fi check</Title>
        <Body>See whether anything on this network looks like a camera.</Body>

        {!attempted && !loading ? (
          <PrimaryButton title="Check Wi-Fi" onPress={scan} loading={loading} />
        ) : null}

        {loading ? (
          <ScanPulse
            title="Checking this Wi-Fi"
            subtitle="Safeteed is looking for devices and camera services on the network you are connected to."
            countText={
              liveCount > 0
                ? `${liveCount} device${liveCount === 1 ? '' : 's'} found so far`
                : 'Looking around this network'
            }
            progress={scanProgress}
            primary={palette.accent}
            secondary={palette.accent}
            tertiary={palette.muted}
          />
        ) : null}

        {progressText && loading ? (
          <Text style={styles.progressText}>{progressText}</Text>
        ) : null}

        {error ? (
          <Card style={styles.errorCard}>
            <Text style={styles.errorTitle}>Wi-Fi check unavailable</Text>
            <Body>{error}</Body>
          </Card>
        ) : null}

        {attempted && !loading && !error ? (
          <>
            <Card>
              <Text style={styles.resultTitle}>
                {cautions.length > 0
                  ? flaggedHeadline(cautions.length)
                  : 'Nothing camera-like found on this Wi-Fi'}
              </Text>
              <Body>
                {cautions.length > 0
                  ? `Safeteed checked ${devices.length} device${
                      devices.length === 1 ? '' : 's'
                    } on this network. A camera service is a reason to take a closer look, not proof of a hidden camera.`
                  : `Safeteed checked ${devices.length} device${
                      devices.length === 1 ? '' : 's'
                    } on this network. Wi-Fi cannot see cameras that are offline or on another network.`}
              </Body>
            </Card>

            {cautions.map(device => {
              const assessment = assessmentFor(device);
              const confidence = classifyNetworkConfidence(device);
              const open = openIp === device.ip;
              const displayName = deviceName(device);
              const isIpOnly = displayName === device.ip;
              const metaText = [confidence.vendor, isIpOnly ? undefined : device.ip]
                .filter(Boolean)
                .join(' · ');

              const a11yLabel = isIpOnly
                ? displayName
                : `${displayName}, ${device.ip}`;
              return (
                <Pressable
                  key={device.ip}
                  accessibilityRole="button"
                  accessibilityLabel={a11yLabel}
                  onPress={() => setOpenIp(open ? null : device.ip)}>
                  <Card style={styles.deviceCard}>
                    <Text style={styles.deviceName}>{displayName}</Text>
                    <Text style={styles.deviceMeta}>
                      {metaText}
                    </Text>
                    {open ? (
                      <View style={styles.detail}>
                        <Text style={styles.detailLabel}>Why this was flagged</Text>
                        <Body>{assessment.userSummary}</Body>
                        {confidence.why.map(reason => (
                          <Body key={reason}>{reason}</Body>
                        ))}
                      </View>
                    ) : (
                      <Text style={styles.tapHint}>Tap for name, address, and why</Text>
                    )}
                  </Card>
                </Pressable>
              );
            })}

            <PrimaryButton
              title="Continue to Bluetooth"
              onPress={() => onContinue(devices)}
            />
            <SecondaryButton title="Check again" onPress={scan} />
          </>
        ) : null}

        {(!attempted || loading || error) && (
          <SecondaryButton
            title="Continue to Bluetooth"
            onPress={() => {
              if (!loading) {
                onContinue(devices);
              }
            }}
          />
        )}

        <SecondaryButton title="Back" onPress={onBack} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  journey: {
    color: palette.accent,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  content: {paddingTop: 10, paddingBottom: 24},
  progressText: {
    color: palette.muted,
    fontWeight: '700',
    textAlign: 'center',
    marginVertical: 10,
  },
  errorCard: {borderColor: palette.danger, marginTop: 16},
  errorTitle: {
    color: palette.danger,
    fontWeight: '800',
    fontSize: 16,
    marginBottom: 6,
  },
  resultTitle: {
    color: palette.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    marginBottom: 8,
  },
  deviceCard: {marginTop: 4},
  deviceName: {
    color: palette.text,
    fontSize: 18,
    fontWeight: '800',
  },
  deviceMeta: {
    color: palette.muted,
    fontSize: 14,
    marginTop: 4,
  },
  tapHint: {
    color: palette.accent,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 8,
  },
  detail: {marginTop: 12, gap: 6},
  detailLabel: {
    color: palette.text,
    fontWeight: '800',
    marginBottom: 4,
  },
});
