import { FileSystem } from 'react-native-file-access';

import { storeEvidencePhoto } from '../src/services/evidenceCapture';

jest.mock('react-native-file-access', () => ({
  Dirs: { CacheDir: '/mock/cache' },
  FileSystem: {
    exists: jest.fn(),
    mkdir: jest.fn(),
    mv: jest.fn(),
  },
}));

describe('storeEvidencePhoto', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    (FileSystem.exists as jest.Mock).mockResolvedValue(false);
    (FileSystem.mkdir as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.mv as jest.Mock).mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  async function runTest(input: string, expectedExt: string): Promise<void> {
    const result = await storeEvidencePhoto(input);
    expect(result).toMatch(new RegExp('\.' + expectedExt + '$'));
  }

  it('preserves .jpg extension', async () => {
    await runTest('/data/photo.jpg', 'jpg');
  });

  it('preserves .jpeg extension', async () => {
    await runTest('/data/photo.jpeg', 'jpeg');
  });

  it('preserves .heic extension', async () => {
    await runTest('/data/photo.heic', 'heic');
  });

  it('preserves .heif extension', async () => {
    await runTest('/data/photo.heif', 'heif');
  });

  it('preserves .png extension', async () => {
    await runTest('/data/photo.png', 'png');
  });

  it('preserves .webp extension', async () => {
    await runTest('/data/photo.webp', 'webp');
  });

  it('preserves uppercase .JPG extension', async () => {
    await runTest('/data/photo.JPG', 'jpg');
  });

  it('preserves uppercase .JPEG extension', async () => {
    await runTest('/data/photo.JPEG', 'jpeg');
  });

  it('preserves uppercase .HEIC extension', async () => {
    await runTest('/data/photo.HEIC', 'heic');
  });

  it('preserves uppercase .HEIF extension', async () => {
    await runTest('/data/photo.HEIF', 'heif');
  });

  it('preserves uppercase .PNG extension', async () => {
    await runTest('/data/photo.PNG', 'png');
  });

  it('preserves uppercase .WEBP extension', async () => {
    await runTest('/data/photo.WEBP', 'webp');
  });

  it('falls back to .jpg for unknown extensions', async () => {
    await runTest('/data/photo.gif', 'jpg');
  });

  it('falls back to .jpg when no extension is present', async () => {
    await runTest('/data/photo', 'jpg');
  });

  it('passes through file:// prefixed paths', async () => {
    const result = await storeEvidencePhoto('file:///data/photo.webp');
    expect(result).toContain('.webp');
    // cleanPath strips the file:// prefix, so mv receives the cleaned path
    expect((FileSystem.mv as jest.Mock).mock.calls[0][0]).toBe(
      '/data/photo.webp',
    );
  });

  it('passes through file:// prefixed paths for all supported extensions', async () => {
    const extensions = [
      { input: 'file:///data/photo.jpg', expected: '/data/photo.jpg' },
      { input: 'file:///data/photo.jpeg', expected: '/data/photo.jpeg' },
      { input: 'file:///data/photo.heic', expected: '/data/photo.heic' },
      { input: 'file:///data/photo.heif', expected: '/data/photo.heif' },
      { input: 'file:///data/photo.png', expected: '/data/photo.png' },
      { input: 'file:///data/photo.webp', expected: '/data/photo.webp' },
    ];
    for (const { input, expected } of extensions) {
      jest.clearAllMocks();
      (FileSystem.exists as jest.Mock).mockResolvedValue(false);
      await storeEvidencePhoto(input);
      expect((FileSystem.mv as jest.Mock).mock.calls[0][0]).toBe(expected);
    }
  });
});
