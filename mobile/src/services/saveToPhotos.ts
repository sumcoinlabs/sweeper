import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

/** Called only from the optional Save to Photos button. */
export async function saveEvidencePhotoToLibrary(path: string): Promise<void> {
  const native = NativeModules.SafeteedPhotoSaver as
    | { savePhoto: (path: string) => Promise<boolean> }
    | undefined;
  if (!native?.savePhoto) {
    throw new Error('Saving to Photos is not available on this device.');
  }

  if (Platform.OS === 'android' && Number(Platform.Version) <= 28) {
    const permission = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
    );
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('Allow storage access in Settings to save photos.');
    }
  }

  try {
    await native.savePhoto(path);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? (error as { code?: string }).code
        : undefined;
    if (code === 'permission_denied') {
      throw new Error('Allow Safeteed to add photos in Settings.');
    }
    throw new Error('Could not save to Photos. Try again.');
  }
}
