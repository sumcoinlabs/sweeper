jest.mock('react-native-file-access', () => {
  const files = new Map<string, string>();
  return {
    Dirs: {DocumentDir: '/documents'},
    FileSystem: {
      exists: jest.fn(async (path: string) => files.has(path)),
      readFile: jest.fn(async (path: string) => {
        if (!files.has(path)) {
          throw new Error('File not found');
        }
        return files.get(path);
      }),
      writeFile: jest.fn(async (path: string, content: string) => {
        files.set(path, content);
      }),
      unlink: jest.fn(async (path: string) => {
        files.delete(path);
      }),
    },
    __files: files,
  };
});

import {clearLocalDeviceData, buildLocalDataExport} from '../src/services/localData';
import {FIRST_RUN_TUTORIAL_FILE} from '../src/services/firstRunTutorial';

const files = (jest.requireMock('react-native-file-access') as {__files: Map<string, string>}).__files;

beforeEach(() => {
  files.clear();
});

describe('local data controls', () => {
  it('clearLocalDeviceData deletes the device ID, consent, scan log, and tutorial marker', async () => {
    files.set('/documents/safeteed-device-id.txt', 'device-123');
    files.set('/documents/safeteed-consent.json', '{"confirmed16Plus":false}');
    files.set('/documents/safeteed-scan-log.txt', 'scan log');
    files.set('/documents/' + FIRST_RUN_TUTORIAL_FILE, 'seen');

    const deleted = await clearLocalDeviceData();

    expect(deleted).toEqual(
      expect.arrayContaining([
        'safeteed-device-id.txt',
        'safeteed-consent.json',
        'safeteed-scan-log.txt',
        FIRST_RUN_TUTORIAL_FILE,
      ]),
    );
    expect(files.size).toBe(0);
  });

  it('clearLocalDeviceData succeeds when nothing is stored', async () => {
    await expect(clearLocalDeviceData()).resolves.toEqual([]);
  });

  it('buildLocalDataExport returns JSON with the stored local data', async () => {
    files.set('/documents/safeteed-device-id.txt', 'device-abc');
    files.set('/documents/safeteed-consent.json', '{"confirmed16Plus":true}');
    files.set('/documents/safeteed-scan-log.txt', 'some log line');

    const parsed = JSON.parse(await buildLocalDataExport());

    expect(parsed.device_id).toBe('device-abc');
    expect(parsed.consent).toEqual({confirmed16Plus: true});
    expect(parsed.scan_log).toBe('some log line');
    expect(parsed.exported_at).toBeDefined();
  });

  it('buildLocalDataExport returns nulls when nothing is stored', async () => {
    const parsed = JSON.parse(await buildLocalDataExport());
    expect(parsed.device_id).toBeNull();
    expect(parsed.consent).toBeNull();
    expect(parsed.scan_log).toBeNull();
  });
});
