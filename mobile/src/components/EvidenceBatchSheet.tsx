import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton, palette } from './ui';
import { saveEvidencePhotoToLibrary } from '../services/saveToPhotos';

export type EvidenceDescription = {
  spot: string;
  look: string;
  room: string;
  note: string;
};

const SPOTS = ['Smoke detector', 'Outlet', 'Clock', 'Vent', 'Decor', 'Other'];
const LOOKS = ['Lens glint', 'Red dot', 'Blue LED', 'Other'];
const ROOMS = ['Bedroom', 'Bathroom', 'Living room', 'Kitchen', 'Office', 'Other'];

function ChipGroup({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <View style={styles.chipGroup}>
      <Text style={styles.chipLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map(option => {
          const selected = option === value;
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityLabel={option}
              accessibilityState={{selected}}
              onPress={() => onChange(selected ? '' : option)}
              style={[styles.chip, selected && styles.chipSelected]}>
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function EvidenceBatchSheet({
  visible,
  photos,
  onCaptureAnother,
  onDone,
  onDiscard,
  onSubmitEvidence,
  canSubmitReports = true,
}: {
  visible: boolean;
  photos: { path: string; createdAt: string }[];
  onCaptureAnother: () => void;
  onDone: () => void;
  onDiscard: () => Promise<void>;
  /** Guided describe + submit. When set, the sheet offers "Submit as evidence". */
  onSubmitEvidence?: (details: EvidenceDescription) => Promise<string>;
  canSubmitReports?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [status, setStatus] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [spot, setSpot] = useState('');
  const [look, setLook] = useState('');
  const [room, setRoom] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const savedRef = useRef<Set<string>>(new Set());
  const [savedCount, setSavedCount] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      setStatus('');
      setConfirmDiscard(false);
      setSubmitted(false);
      setSpot('');
      setLook('');
      setRoom('');
      setNote('');
    }
  }, [visible]);

  const described = Boolean(spot && look && room);

  const submitEvidence = async () => {
    if (!onSubmitEvidence || busyRef.current || !described) return;
    busyRef.current = true;
    setBusy(true);
    setStatus('');
    try {
      const message = await onSubmitEvidence({spot, look, room, note});
      if (mountedRef.current) {
        setStatus(message);
        setSubmitted(true);
      }
    } catch (error) {
      if (mountedRef.current) {
        setStatus(
          !canSubmitReports || (error instanceof Error && /16 or older/.test(error.message))
            ? 'Not submitted. Check "I am 16 or older" on the home screen first. Your photos stay on this device.'
            : 'Not submitted. Check your connection and try again. Your photos stay on this device.',
        );
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const allSaved =
    photos.length > 0 &&
    photos.every(photo => savedRef.current.has(photo.path));

  const save = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus('');
    try {
      for (const photo of photos) {
        if (savedRef.current.has(photo.path)) continue;
        await saveEvidencePhotoToLibrary(photo.path);
        savedRef.current.add(photo.path);
      }
      if (mountedRef.current) setStatus('Saved to Photos.');
    } catch (error) {
      if (mountedRef.current) {
        setStatus(
          error instanceof Error
            ? error.message
            : 'Could not save to Photos. Try again.',
        );
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
        setSavedCount(savedRef.current.size);
      }
    }
  };

  const discard = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onDiscard();
      savedRef.current.clear();
      if (mountedRef.current) {
        setSavedCount(0);
        setConfirmDiscard(false);
      }
    } catch {
      if (mountedRef.current) {
        setStatus('Could not discard photos. Try again.');
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  const close = () => {
    if (!busyRef.current) onDone();
  };

  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={close}
    >
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: height * 0.75,
              paddingBottom: insets.bottom + 16,
            },
          ]}
        >
          <ScrollView bounces={false}>
            <Text accessibilityRole="header" style={styles.title}>
              {confirmDiscard ? 'Discard all photos?' : 'Capture another?'}
            </Text>
            <Text style={styles.subtitle}>
              {photos.length === 1
                ? '1 photo kept.'
                : photos.length + ' photos kept.'}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbnails}
            >
              {photos.map((photo, index) => (
                <Image
                  key={photo.path}
                  source={{
                    uri: photo.path.startsWith('file://')
                      ? photo.path
                      : 'file://' + photo.path,
                  }}
                  style={styles.thumbnail}
                  accessible
                  accessibilityLabel={'Evidence photo ' + (index + 1)}
                />
              ))}
            </ScrollView>

            {confirmDiscard ? (
              <>
                <PrimaryButton
                  title="Keep photos"
                  onPress={() => setConfirmDiscard(false)}
                  disabled={busy}
                />
                <Action
                  title="Discard"
                  label="Discard all photos"
                  onPress={discard}
                  disabled={busy}
                  danger
                />
              </>
            ) : (
              <>
                {onSubmitEvidence && !submitted ? (
                  <>
                    <Text style={styles.describeTitle}>Describe what you found</Text>
                    <ChipGroup label="Where is it?" options={SPOTS} value={spot} onChange={setSpot} />
                    <ChipGroup label="What did it look like?" options={LOOKS} value={look} onChange={setLook} />
                    <ChipGroup label="Which room?" options={ROOMS} value={room} onChange={setRoom} />
                    <TextInput
                      value={note}
                      onChangeText={setNote}
                      placeholder="Optional note"
                      placeholderTextColor={palette.muted}
                      style={styles.noteInput}
                      accessibilityLabel="Optional note"
                    />
                    {!canSubmitReports ? (
                      <Text style={styles.status}>
                        Check "I am 16 or older" on the home screen to submit reports.
                      </Text>
                    ) : null}
                    <PrimaryButton
                      title={busy ? 'Submitting…' : 'Submit as evidence'}
                      onPress={submitEvidence}
                      disabled={busy || !described || !canSubmitReports}
                    />
                  </>
                ) : null}
                {submitted ? (
                  <Action title="Done" onPress={onDone} disabled={busy} />
                ) : null}
                {!submitted ? (
                  <>
                    <PrimaryButton
                      title="Capture another"
                      onPress={onCaptureAnother}
                      disabled={busy}
                    />
                    <Action title="Done" onPress={onDone} disabled={busy} />
                    <View style={styles.secondaryRow}>
                      <Action
                        title={
                          busy
                            ? 'Saving…'
                            : allSaved && savedCount > 0
                            ? 'Saved to Photos'
                            : 'Save to Photos'
                        }
                        onPress={save}
                        disabled={busy || photos.length === 0 || allSaved}
                      />
                      <Action
                        title="Discard"
                        label="Discard photos"
                        onPress={() => setConfirmDiscard(true)}
                        disabled={busy}
                      />
                    </View>
                  </>
                ) : null}
              </>
            )}
            {status ? (
              <Text accessibilityLiveRegion="polite" style={styles.status}>
                {status}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Action({
  title,
  label,
  onPress,
  disabled,
  danger = false,
}: {
  title: string;
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.action, disabled && styles.disabled]}
    >
      <Text style={[styles.actionText, danger && { color: palette.danger }]}>
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: palette.panel,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  title: { color: palette.text, fontSize: 26, fontWeight: '700' },
  subtitle: { color: palette.muted, fontSize: 15, marginTop: 6 },
  thumbnails: { gap: 10, paddingVertical: 20 },
  thumbnail: {
    width: 112,
    height: 140,
    borderRadius: 14,
    backgroundColor: palette.panel2,
  },
  secondaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 4,
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  actionText: { color: palette.text, fontSize: 16, fontWeight: '600' },
  status: {
    color: palette.muted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 12,
  },
  disabled: { opacity: 0.45 },
  describeTitle: { color: palette.text, fontSize: 18, fontWeight: '700', marginTop: 4 },
  chipGroup: { marginTop: 12 },
  chipLabel: { color: palette.muted, fontSize: 14, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: palette.panel2,
  },
  chipSelected: { backgroundColor: palette.accent },
  chipText: { color: palette.text, fontSize: 15, fontWeight: '600' },
  chipTextSelected: { color: '#08110f' },
  noteInput: {
    marginTop: 12,
    marginBottom: 12,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: palette.text,
    backgroundColor: palette.panel2,
  },
});
