const mockFiles = new Map<string, ArrayBuffer>();
const mockDirs = new Set<string>();
let mockScoringFails = false;

jest.mock('react-native-file-access', () => ({
  Dirs: { CacheDir: '/cache' },
  FileSystem: {
    exists: jest.fn(async (p: string) => mockFiles.has(p) || mockDirs.has(p)),
    mkdir: jest.fn(async (p: string) => {
      mockDirs.add(p);
    }),
    mv: jest.fn(async (from: string, to: string) => {
      const data = mockFiles.get(from);
      if (!data) throw new Error('missing file');
      mockFiles.set(to, data);
      mockFiles.delete(from);
    }),
    unlink: jest.fn(async (p: string) => {
      mockFiles.delete(p);
      mockDirs.delete(p);
      for (const key of Array.from(mockFiles.keys())) {
        if (key.startsWith(p + '/')) mockFiles.delete(key);
      }
    }),
  },
}));

jest.mock('react-native-nitro-image', () => ({
  loadImage: jest.fn(async ({ filePath }: { filePath: string }) => {
    if (mockScoringFails) throw new Error('decode failed');
    const buffer = mockFiles.get(filePath)!;
    const image = {
      width: 8,
      height: 8,
      resizeAsync: async () => image,
      toRawPixelDataAsync: async () => ({
        buffer,
        width: 8,
        height: 8,
        pixelFormat: 'BGRA',
      }),
      dispose: jest.fn(),
    };
    return image;
  }),
}));

import { PermissionsAndroid } from 'react-native';
import {
  captureEvidenceBurst,
  clearEvidenceCache,
  sharpnessOfPixels,
} from '../src/services/evidenceCapture';

function pixels(kind: 'sharp' | 'flat' | 'soft'): ArrayBuffer {
  const data = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const value =
        kind === 'sharp'
          ? (x + y) % 2 === 0
            ? 255
            : 0
          : kind === 'soft'
          ? (x + y) % 2 === 0
            ? 140
            : 110
          : 120;
      const i = (y * 8 + x) * 4;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  return data.buffer as ArrayBuffer;
}

const sharp = pixels('sharp');
const flat = pixels('flat');
const soft = pixels('soft');

function camera(frames: ArrayBuffer[]) {
  let index = 0;
  return jest.fn(async () => {
    const path = '/tmp/camera-' + index + '.jpg';
    mockFiles.set(path, frames[index++]);
    return path;
  });
}

beforeEach(() => {
  mockFiles.clear();
  mockDirs.clear();
  mockScoringFails = false;
});

test('sharpness distinguishes sharp, soft and flat BGRA images', () => {
  const a = sharpnessOfPixels(sharp, 8, 8, 'BGRA');
  const b = sharpnessOfPixels(soft, 8, 8, 'BGRA');
  expect(a).toBeGreaterThan(b);
  expect(b).toBeGreaterThan(0);
  expect(sharpnessOfPixels(flat, 8, 8, 'BGRA')).toBe(0);
});

test('keeps only the sharpest of three frames in private cache without permission prompts', async () => {
  const request = jest.spyOn(PermissionsAndroid, 'request');
  const capture = camera([flat, sharp, soft]);
  const result = await captureEvidenceBurst(capture);

  expect(capture).toHaveBeenCalledTimes(3);
  expect(result).toMatch(/^\/cache\/safeteed-evidence\/.+\.jpg$/);
  expect(Array.from(mockFiles.keys())).toEqual([result]);
  expect(mockFiles.get(result!)).toBe(sharp);
  expect(request).not.toHaveBeenCalled();
  request.mockRestore();
});

test('cancellation deletes every captured frame', async () => {
  let cancelled = false;
  const inner = camera([flat, sharp, soft]);
  const capture = jest.fn(async () => {
    const path = await inner();
    if (inner.mock.calls.length === 2) cancelled = true;
    return path;
  });
  await expect(
    captureEvidenceBurst(capture, { isCancelled: () => cancelled }),
  ).resolves.toBeNull();
  expect(mockFiles.size).toBe(0);
});

test('fails when no frame can be captured', async () => {
  const capture = jest.fn(async () => {
    throw new Error('camera off');
  });
  await expect(captureEvidenceBurst(capture)).rejects.toThrow(
    'Could not take a photo',
  );
  expect(mockFiles.size).toBe(0);
});

test('continues after a failed frame and falls back when scoring fails', async () => {
  mockScoringFails = true;
  const inner = camera([flat, soft]);
  let calls = 0;
  const result = await captureEvidenceBurst(async () => {
    calls += 1;
    if (calls === 1) throw new Error('dropped');
    return inner();
  });
  expect(Array.from(mockFiles.keys())).toEqual([result]);
  expect(mockFiles.get(result!)).toBe(flat);
});

test('clears the evidence cache and is safe to call again', async () => {
  await captureEvidenceBurst(camera([flat, sharp, soft]));
  mockFiles.set('/cache/unrelated.txt', flat);
  await clearEvidenceCache();
  await clearEvidenceCache();
  expect(Array.from(mockFiles.keys())).toEqual(['/cache/unrelated.txt']);
});
