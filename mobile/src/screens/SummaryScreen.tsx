import React, {useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {
  Body,
  Card,
  PrimaryButton,
  RiskPill,
  Screen,
  SecondaryButton,
  Subtitle,
  Title,
  palette,
} from '../components/ui';
import {submitSweep} from '../services/api';
import {clearEvidenceCache} from '../services/evidenceCapture';
import type {SweepSession} from '../types';
import {calculateRisk} from '../utils/risk';

export function SummaryScreen({
  session,
  onNotes,
  onBack,
  onRestart,
  modeSwitcher,
  canSubmitReports = true,
  onPhotosCleared,
}: {
  session: SweepSession;
  onNotes: (notes: string) => void;
  onBack: () => void;
  onRestart: () => void;
  /** Guided / Quick mode switcher rendered above the step content. */
  modeSwitcher?: ReactNode;
  canSubmitReports?: boolean;
  onPhotosCleared?: () => void;
}) {
  const risk = useMemo(() => calculateRisk(session), [session]);
  const [notes, setNotes] = useState(session.notes);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState('');

  const suspiciousPhysical = session.checklist.filter(
    item => item.status === 'suspicious',
  ).length;
  const suspiciousNetwork = session.networkDevices.filter(
    item => item.suspicionScore >= 20,
  ).length;
  const suspiciousBle = session.bleDevices.filter(
    item => item.suspicionScore >= 10,
  ).length;

  const locationLabel = session.location
    ? [
        session.location.locality,
        session.location.administrativeArea,
        session.location.country,
      ]
        .filter(Boolean)
        .join(', ') || 'GPS location'
    : 'No GPS location';

  const coordinateLabel = session.location
    ? `${session.location.lat.toFixed(5)}, ${session.location.lng.toFixed(5)} · ±${Math.round(
        session.location.accuracy ?? 0,
      )} m`
    : '';

  const submit = async () => {
    if (!canSubmitReports) {
      setStatus('Check "I am 16 or older" on the home screen to submit reports.');
      return;
    }
    setSubmitting(true);
    setStatus('');

    try {
      onNotes(notes);
      const payload = {...session, notes};
      const result = await submitSweep(payload);

      const kept = result.photosKeptOnDevice;
      // The current backend stores reports only. Keep photos that were not
      // uploaded so a successful report cannot destroy the only copy.
      if (payload.photos.length > 0 && kept === 0) {
        try {
          await clearEvidenceCache();
          onPhotosCleared?.();
        } catch {
          // The report was submitted; the cache can be cleared with a new sweep.
        }
      }
      const photoNote = kept
        ? ` · ${kept} evidence photo${kept === 1 ? '' : 's'} kept on this device (photo upload is not available yet)`
        : '';
      const duplicateNote = result.duplicate_reporter
        ? ' · you already reported this location, so it was updated'
        : '';
      const propertyStatus = result.property?.status
        ? ` · location status: ${result.property.status.replace(/_/g, ' ')}`
        : '';

      setStatus(
        `Submitted to Safeteed for review · report ${result.report_id}${propertyStatus}${duplicateNote}${photoNote}`,
      );
    } catch (e) {
      setStatus(
        `Not submitted: ${
          e instanceof Error ? e.message : String(e)
        }. The sweep remains available on this device.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        {modeSwitcher}
        <Text style={styles.journey}>Step 4 of 4 · Honest review</Text>
        <Title>Sweep summary</Title>
        <RiskPill score={risk.score} label={risk.label} />
        <Body>
          This is an evidence-weighted concern score, not a determination that a
          hidden camera exists.
        </Body>
        <Body>
          No lens glints or network hits seen yet is not an all-clear. Offline,
          SD-card, or angled cameras still need a quick physical check.
        </Body>

        {!canSubmitReports && (
          <Text style={styles.status}>
            Check "I am 16 or older" on the home screen to submit reports.
          </Text>
        )}

        <PrimaryButton
          title="Submit evidence"
          onPress={submit}
          loading={submitting}
          disabled={!session.location || !canSubmitReports}
        />

        {status ? <Text style={styles.status}>{status}</Text> : null}
        <Card>
          <Subtitle>Current GPS location</Subtitle>
          <Text style={styles.location}>{locationLabel}</Text>
          {coordinateLabel ? <Body>{coordinateLabel}</Body> : null}
        </Card>

        <Card>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>LAN hosts found</Text>
            <Text style={styles.value}>{session.networkDevices.length}</Text>
          </View>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>LAN devices to review</Text>
            <Text style={styles.value}>{suspiciousNetwork}</Text>
          </View>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>BLE devices found</Text>
            <Text style={styles.value}>{session.bleDevices.length}</Text>
          </View>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>BLE camera/security matches</Text>
            <Text style={styles.value}>{suspiciousBle}</Text>
          </View>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>Physical suspicious marks</Text>
            <Text style={styles.value}>{suspiciousPhysical}</Text>
          </View>
          <View style={styles.metricRow}>
            <Text style={styles.metric}>Evidence photos</Text>
            <Text style={styles.value}>{session.photos.length}</Text>
          </View>
        </Card>

        {risk.reasons.length ? (
          <Card>
            <Subtitle>Why this score changed</Subtitle>
            {risk.reasons.map((reason, index) => (
              <Text key={`${index}-${reason}`} style={styles.reason}>
                • {reason}
              </Text>
            ))}
          </Card>
        ) : (
          <Card>
            <Body>
              No camera-specific network/Bluetooth evidence or suspicious
              physical findings contributed to the score.
            </Body>
          </Card>
        )}

        <Text style={styles.label}>Notes</Text>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          onBlur={() => onNotes(notes)}
          multiline
          placeholder="Optional notes about the room or findings"
          placeholderTextColor={palette.muted}
          style={styles.input}
        />

        <SecondaryButton title="Back to physical check" onPress={onBack} />
        <SecondaryButton title="Start a new sweep" onPress={onRestart} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  journey: {color: '#58D6C0', fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 6},
  content: {paddingBottom: 48},
  location: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 5,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  metric: {color: palette.muted, fontSize: 14, flex: 1},
  value: {color: palette.text, fontWeight: '900'},
  reason: {color: palette.text, lineHeight: 21, marginTop: 5},
  label: {
    color: palette.text,
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 6,
  },
  input: {
    minHeight: 90,
    color: palette.text,
    backgroundColor: palette.panel,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    textAlignVertical: 'top',
  },
  status: {
    color: palette.accent,
    marginTop: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
});
