import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton, palette } from './ui';
import { saveEvidencePhotoToLibrary } from '../services/saveToPhotos';

export function EvidenceBatchSheet({
  visible,
  photos,
  onCaptureAnother,
  onDone,
  onDiscard,
}: {
  visible: boolean;
  photos: { path: string; createdAt: string }[];
  onCaptureAnother: () => void;
  onDone: () => void;
  onDiscard: () => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [status, setStatus] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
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
    }
  }, [visible]);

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
});
