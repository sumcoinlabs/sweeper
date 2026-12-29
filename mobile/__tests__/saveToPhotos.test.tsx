jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { saveEvidencePhotoToLibrary } from '../src/services/saveToPhotos';
import { EvidenceBatchSheet } from '../src/components/EvidenceBatchSheet';

const originalOS = Platform.OS;
const originalVersion = Object.getOwnPropertyDescriptor(Platform, 'Version');
const savePhoto = jest.fn();

function setPlatform(os: 'ios' | 'android', Version: number) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  Object.defineProperty(Platform, 'Version', {
    configurable: true,
    value: Version,
  });
}

beforeEach(() => {
  jest.restoreAllMocks();
  savePhoto.mockReset();
  savePhoto.mockResolvedValue(true);
  NativeModules.SafeteedPhotoSaver = { savePhoto };
  setPlatform('ios', 17);
});

afterAll(() => {
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: originalOS,
  });
  if (originalVersion)
    Object.defineProperty(Platform, 'Version', originalVersion);
  delete NativeModules.SafeteedPhotoSaver;
});

test('Android 10 and later save without asking for storage permission', async () => {
  setPlatform('android', 34);
  const request = jest.spyOn(PermissionsAndroid, 'request');
  await saveEvidencePhotoToLibrary('/cache/a.jpg');
  expect(request).not.toHaveBeenCalled();
  expect(savePhoto).toHaveBeenCalledWith('/cache/a.jpg');
});

test('Android 9 requests storage permission only when saving and respects denial', async () => {
  setPlatform('android', 28);
  const request = jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  await expect(saveEvidencePhotoToLibrary('/cache/a.jpg')).rejects.toThrow(
    'Allow storage access',
  );
  expect(request).toHaveBeenCalledWith(
    PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
  );
  expect(savePhoto).not.toHaveBeenCalled();

  request.mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  await saveEvidencePhotoToLibrary('/cache/a.jpg');
  expect(savePhoto).toHaveBeenCalledTimes(1);
});

test('reports iOS denial and a missing native module', async () => {
  savePhoto.mockRejectedValueOnce({ code: 'permission_denied' });
  await expect(saveEvidencePhotoToLibrary('/cache/a.jpg')).rejects.toThrow(
    'Allow Safeteed to add photos in Settings.',
  );
  delete NativeModules.SafeteedPhotoSaver;
  await expect(saveEvidencePhotoToLibrary('/cache/a.jpg')).rejects.toThrow(
    'Saving to Photos is not available',
  );
});

test('batch sheet saves only on tap, retries only unsaved photos, and confirms discard', async () => {
  const onDiscard = jest.fn(async () => undefined);
  const onCaptureAnother = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <EvidenceBatchSheet
          visible
          photos={[
            {
              path: '/cache/safeteed-evidence/1.jpg',
              createdAt: '2026-12-28T00:00:00Z',
            },
            {
              path: '/cache/safeteed-evidence/2.jpg',
              createdAt: '2026-12-28T00:00:01Z',
            },
          ]}
          onCaptureAnother={onCaptureAnother}
          onDone={() => undefined}
          onDiscard={onDiscard}
        />
      </SafeAreaProvider>,
    );
  });

  const press = async (label: string) => {
    const target = tree.root.findAll(
      node =>
        node.props.accessibilityLabel === label &&
        typeof node.props.onPress === 'function',
    )[0];
    expect(target).toBeDefined();
    await act(async () => {
      await target.props.onPress();
    });
  };

  expect(savePhoto).not.toHaveBeenCalled();
  await press('Capture another');
  expect(onCaptureAnother).toHaveBeenCalledTimes(1);

  savePhoto
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new Error('write failed'));
  await press('Save to Photos');
  expect(savePhoto).toHaveBeenCalledTimes(2);
  await press('Save to Photos');
  expect(savePhoto.mock.calls.map(call => call[0])).toEqual([
    '/cache/safeteed-evidence/1.jpg',
    '/cache/safeteed-evidence/2.jpg',
    '/cache/safeteed-evidence/2.jpg',
  ]);

  await press('Discard photos');
  expect(onDiscard).not.toHaveBeenCalled();
  await press('Discard all photos');
  expect(onDiscard).toHaveBeenCalledTimes(1);

  await act(async () => tree.unmount());
});
