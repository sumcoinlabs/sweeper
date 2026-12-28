import {Dirs, FileSystem} from 'react-native-file-access';

export const DEVICE_ID_FILE = Dirs.DocumentDir + '/safeteed-device-id.txt';

let cachedDeviceId: string | null = null;
let inFlightPromise: Promise<string> | null = null;

function generateRandomUUID(): string {
  const bytes = new Uint8Array(16);
  const cryptoObj = typeof globalThis !== 'undefined' && (globalThis as any).crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  // Set version 4 and variant bits
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function createUuidV4(): string {
  return generateRandomUUID();
}

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isStableDeviceId(value: string): boolean {
  return UUID_V4_REGEX.test(value);
}

export async function getStableDeviceId(): Promise<string> {
  if (cachedDeviceId !== null) {
    return cachedDeviceId;
  }
  if (inFlightPromise !== null) {
    return inFlightPromise;
  }
  inFlightPromise = (async () => {
    try {
      const exists = await FileSystem.exists(DEVICE_ID_FILE);
      if (exists) {
        const stored = (await FileSystem.readFile(DEVICE_ID_FILE, 'utf8')).trim();
        if (isStableDeviceId(stored)) {
          cachedDeviceId = stored;
          return stored;
        }
      }
    } catch (_e) {
      // File access failed, fall through to generate new ID
    }
    const newId = createUuidV4();
    try {
      await FileSystem.writeFile(DEVICE_ID_FILE, newId, 'utf8');
    } catch (_e) {
      // Write failed, still return the ID
    }
    cachedDeviceId = newId;
    return newId;
  })();
  const result = await inFlightPromise;
  inFlightPromise = null;
  return result;
}

export function clearStableDeviceId(): void {
  cachedDeviceId = null;
}

export function resetStableDeviceIdCacheForTests(): void {
  cachedDeviceId = null;
  inFlightPromise = null;
}
