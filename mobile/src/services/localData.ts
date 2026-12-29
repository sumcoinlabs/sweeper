import { Dirs, FileSystem } from 'react-native-file-access';
import { FIRST_RUN_TUTORIAL_FILE } from './firstRunTutorial';
import { clearStableDeviceId } from '../auth/deviceId';

const FILES = [
  'safeteed-device-id.txt',
  'safeteed-consent.json',
  'safeteed-scan-log.txt',
  FIRST_RUN_TUTORIAL_FILE,
];

export async function clearLocalDeviceData(): Promise<string[]> {
  const deleted: string[] = [];
  for (const file of FILES) {
    const path = Dirs.DocumentDir + '/' + file;
    try {
      const exists = await FileSystem.exists(path);
      if (exists) {
        await FileSystem.unlink(path);
        deleted.push(file);
      }
    } catch {
      // ignore individual failures
    }
  }
  const evidenceDir = Dirs.CacheDir + '/safeteed-evidence';
  try {
    if (await FileSystem.exists(evidenceDir)) {
      await FileSystem.unlink(evidenceDir);
      deleted.push('safeteed-evidence');
    }
  } catch {
    // ignore individual failures
  }
  // Clear the in-memory cache if available
  try {
    clearStableDeviceId();
  } catch {
    // clearStableDeviceId may not exist on all builds; ignore
  }
  return deleted;
}

export async function buildLocalDataExport(): Promise<string> {
  let deviceId: string | null = null;
  try {
    const path = Dirs.DocumentDir + '/safeteed-device-id.txt';
    const exists = await FileSystem.exists(path);
    if (exists) {
      deviceId = await FileSystem.readFile(path, 'utf8');
    }
  } catch {
    // ignore
  }

  let consent: unknown = null;
  try {
    const path = Dirs.DocumentDir + '/safeteed-consent.json';
    const exists = await FileSystem.exists(path);
    if (exists) {
      const raw = await FileSystem.readFile(path, 'utf8');
      consent = JSON.parse(raw);
    }
  } catch {
    // ignore
  }

  let scanLog: string | null = null;
  try {
    const path = Dirs.DocumentDir + '/safeteed-scan-log.txt';
    const exists = await FileSystem.exists(path);
    if (exists) {
      scanLog = await FileSystem.readFile(path, 'utf8');
    }
  } catch {
    // ignore
  }

  return JSON.stringify({
    exported_at: new Date().toISOString(),
    device_id: deviceId,
    consent,
    scan_log: scanLog,
  });
}
