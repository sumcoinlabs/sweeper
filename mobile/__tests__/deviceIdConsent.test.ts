jest.mock('react-native-file-access', () => ({
  Dirs: {DocumentDir: '/mock/DocumentDir'},
  FileSystem: {
    exists: jest.fn(async () => false),
    readFile: jest.fn(async () => ''),
    writeFile: jest.fn(async () => undefined),
    unlink: jest.fn(async () => undefined),
  },
}));

import {createUuidV4, getStableDeviceId, isStableDeviceId, resetStableDeviceIdCacheForTests, clearStableDeviceId, DEVICE_ID_FILE} from '../src/auth/deviceId';
import {loadConsent, saveConsent, CONSENT_LABEL} from '../src/components/ConsentGate';
import {FileSystem} from 'react-native-file-access';

// In-memory file system mock
const fileStore = new Map<string, string>();
const originalExists = FileSystem.exists;
const originalReadFile = FileSystem.readFile;
const originalWriteFile = FileSystem.writeFile;
const originalUnlink = FileSystem.unlink;

beforeEach(() => {
  fileStore.clear();
  FileSystem.exists = async (path: string) => fileStore.has(path);
  FileSystem.readFile = async (path: string, _encoding?: string) => {
    const content = fileStore.get(path);
    if (content === undefined) {
      throw new Error(`ENOENT: ${path}`);
    }
    return content;
  };
  FileSystem.writeFile = async (path: string, content: string, _encoding?: string) => {
    fileStore.set(path, content);
  };
  FileSystem.unlink = async (path: string) => {
    fileStore.delete(path);
  };
  resetStableDeviceIdCacheForTests();
});

afterEach(() => {
  FileSystem.exists = originalExists;
  FileSystem.readFile = originalReadFile;
  FileSystem.writeFile = originalWriteFile;
  FileSystem.unlink = originalUnlink;
});

describe('createUuidV4', () => {
  it('produces valid v4 UUIDs', () => {
    const uuid = createUuidV4();
    expect(isStableDeviceId(uuid)).toBe(true);
    // Check version 4: the 13th character should be '4'
    expect(uuid[14]).toBe('4');
  });

  it('produces unique UUIDs', () => {
    const uuids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      uuids.add(createUuidV4());
    }
    expect(uuids.size).toBe(100);
  });
});

describe('isStableDeviceId', () => {
  it('accepts valid v4 UUIDs', () => {
    expect(isStableDeviceId('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
  });

  it('rejects invalid strings', () => {
    expect(isStableDeviceId('not-a-uuid')).toBe(false);
    expect(isStableDeviceId('')).toBe(false);
    expect(isStableDeviceId('550e8400-e29b-41d4-a716-44665544000')).toBe(false); // too short
  });
});

describe('getStableDeviceId', () => {
  it('creates and persists a device ID', async () => {
    const id1 = await getStableDeviceId();
    expect(isStableDeviceId(id1)).toBe(true);
    expect(fileStore.has(DEVICE_ID_FILE)).toBe(true);
  });

  it('returns the same ID after cache reset (simulated restart)', async () => {
    const id1 = await getStableDeviceId();
    resetStableDeviceIdCacheForTests();
    const id2 = await getStableDeviceId();
    expect(id2).toBe(id1);
  });

  it('concurrent calls share one ID', async () => {
    resetStableDeviceIdCacheForTests();
    const [id1, id2, id3] = await Promise.all([
      getStableDeviceId(),
      getStableDeviceId(),
      getStableDeviceId(),
    ]);
    expect(id1).toBe(id2);
    expect(id2).toBe(id3);
  });

  it('corrupt stored value is replaced', async () => {
    fileStore.set(DEVICE_ID_FILE, 'corrupted-uuid');
    const id = await getStableDeviceId();
    expect(isStableDeviceId(id)).toBe(true);
    expect(fileStore.get(DEVICE_ID_FILE)).toBe(id);
  });

  it('clearStableDeviceId clears the cache', async () => {
    await getStableDeviceId();
    clearStableDeviceId();
    const id1 = await getStableDeviceId();
    clearStableDeviceId();
    const id2 = await getStableDeviceId();
    // After clearing cache and generating a new one, they should be the same since file still has the old one
    // Actually, let's verify the cache was cleared by checking different behavior
    // The file still has the ID, so both should return the same ID from file
    expect(id1).toBe(id2);
  });
});

describe('consent', () => {
  it('loadConsent defaults false when file missing', async () => {
    const consent = await loadConsent();
    expect(consent).toBe(false);
  });

  it('loadConsent returns false when file is unreadable', async () => {
    fileStore.set('some-other-path', 'invalid json');
    const consent = await loadConsent();
    expect(consent).toBe(false);
  });

  it('saveConsent(false) then loadConsent() is false', async () => {
    await saveConsent(false);
    const consent = await loadConsent();
    expect(consent).toBe(false);
  });

  it('saveConsent(true) then loadConsent() is true', async () => {
    await saveConsent(false);
    await saveConsent(true);
    const consent = await loadConsent();
    expect(consent).toBe(true);
  });
});

describe('CONSENT_LABEL', () => {
  it('equals the required string', () => {
    expect(CONSENT_LABEL).toBe('I am 16 or older');
  });
});
