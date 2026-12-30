import { Dirs, FileSystem } from 'react-native-file-access';

let counter = 0;

export function evidenceCacheDir(): string {
  return Dirs.CacheDir + '/safeteed-evidence';
}

function cleanPath(path: string): string {
  return path.startsWith('file://') ? path.slice('file://'.length) : path;
}

// Offsets for red, green and blue; all formats other than RGB and BGR use 4 bytes.
const CHANNELS: Record<string, [number, number, number]> = {
  RGB: [0, 1, 2],
  BGR: [2, 1, 0],
  ARGB: [1, 2, 3],
  ABGR: [3, 2, 1],
  BGRA: [2, 1, 0],
  RGBA: [0, 1, 2],
  XRGB: [1, 2, 3],
  BGRX: [2, 1, 0],
  XBGR: [3, 2, 1],
  RGBX: [0, 1, 2],
};

/** Variance of the Laplacian: larger values indicate a sharper image. */
export function sharpnessOfPixels(
  buffer: ArrayBuffer,
  width: number,
  height: number,
  pixelFormat: string,
): number {
  if (width < 3 || height < 3) return 0;
  const data = new Uint8Array(buffer);
  const bpp = pixelFormat === 'RGB' || pixelFormat === 'BGR' ? 3 : 4;
  const stride = Math.floor(data.length / height);
  if (stride < width * bpp) return 0;
  const [ri, gi, bi] = CHANNELS[pixelFormat] ?? CHANNELS.RGBA;
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * stride + x * bpp;
      gray[y * width + x] =
        (data[i + ri] * 299 + data[i + gi] * 587 + data[i + bi] * 114) / 1000;
    }
  }
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap =
        gray[i - width] +
        gray[i + width] +
        gray[i - 1] +
        gray[i + 1] -
        4 * gray[i];
      sum += lap;
      sumSquares += lap * lap;
      count++;
    }
  }
  const mean = sum / count;
  return Math.max(0, sumSquares / count - mean * mean);
}

async function removeFile(path: string): Promise<void> {
  try {
    const clean = cleanPath(path);
    if (await FileSystem.exists(clean)) {
      await FileSystem.unlink(clean);
    }
  } catch {
    // Best-effort cleanup must not hide the capture result.
  }
}

export async function storeEvidencePhoto(path: string): Promise<string> {
  const source = cleanPath(path);
  try {
    const dir = evidenceCacheDir();
    if (!(await FileSystem.exists(dir))) {
      await FileSystem.mkdir(dir);
    }
    const match = /\.([a-zA-Z0-9]+)$/.exec(source);
    const candidate = match ? match[1].toLowerCase() : 'jpg';
    const ext = ['jpg', 'jpeg', 'heic', 'heif', 'png', 'webp'].includes(candidate)
      ? candidate
      : 'jpg';
    counter += 1;
    const destination =
      dir +
      '/' +
      Date.now() +
      '-' +
      counter +
      '-' +
      Math.random().toString(36).slice(2, 8) +
      '.' +
      ext;
    await FileSystem.mv(source, destination);
    return destination;
  } catch (error) {
    await removeFile(source);
    throw error;
  }
}

async function scorePhoto(path: string): Promise<number> {
  type ImageModule = typeof import('react-native-nitro-image');
  type Image = Awaited<ReturnType<ImageModule['loadImage']>>;
  let image: Image | null = null;
  let resized: Image | null = null;
  try {
    const { loadImage } = require('react-native-nitro-image') as ImageModule;
    image = await loadImage({ filePath: path });
    const width = 128;
    const height = Math.max(
      3,
      Math.round((width * image.height) / Math.max(1, image.width)),
    );
    resized = await image.resizeAsync(width, height);
    const raw = await resized.toRawPixelDataAsync();
    return sharpnessOfPixels(
      raw.buffer,
      raw.width,
      raw.height,
      raw.pixelFormat,
    );
  } catch {
    return -1;
  } finally {
    try {
      if (resized && resized !== image) resized.dispose();
    } catch {
      // Disposal is optional.
    }
    try {
      image?.dispose();
    } catch {
      // Disposal is optional.
    }
  }
}

/**
 * Capture a short burst into the app's private cache and keep only the sharpest
 * frame. This never accesses or requests the device photo library.
 */
export async function captureEvidenceBurst(
  capture: () => Promise<string>,
  options?: { frames?: number; isCancelled?: () => boolean },
): Promise<string | null> {
  const requested = options?.frames ?? 3;
  const count = Number.isFinite(requested)
    ? Math.max(3, Math.min(5, Math.round(requested)))
    : 3;
  const cancelled = options?.isCancelled ?? (() => false);
  const frames: { path: string; score: number }[] = [];
  let kept: string | null = null;

  try {
    for (let i = 0; i < count; i++) {
      if (cancelled()) return null;
      let captured: string;
      try {
        captured = await capture();
      } catch {
        continue;
      }
      if (!captured) continue;
      let stored: string;
      try {
        stored = await storeEvidencePhoto(captured);
      } catch {
        continue;
      }
      const frame = { path: stored, score: -1 };
      frames.push(frame);
      if (cancelled()) return null;
      frame.score = await scorePhoto(stored);
      if (cancelled()) return null;
    }

    if (frames.length === 0) {
      throw new Error('Could not take a photo. Try again.');
    }
    let best = frames[0];
    for (const frame of frames) {
      if (frame.score > best.score) best = frame;
    }
    kept = best.path;
    return kept;
  } finally {
    for (const frame of frames) {
      if (frame.path !== kept) await removeFile(frame.path);
    }
  }
}

export async function removeEvidencePhoto(path: string): Promise<void> {
  const clean = cleanPath(path);
  if (clean.startsWith(evidenceCacheDir() + '/')) {
    await removeFile(clean);
  }
}

export async function clearEvidenceCache(): Promise<void> {
  const dir = evidenceCacheDir();
  // Best-effort cleanup: delete the cached frames one by one first, then the
  // directory, and never throw, so Discard and post-submit cleanup cannot fail.
  try {
    if (!(await FileSystem.exists(dir))) {
      return;
    }
  } catch {
    return;
  }
  try {
    for (const name of await FileSystem.ls(dir)) {
      await removeFile(dir + '/' + name);
    }
  } catch {
    // Listing can fail; fall through to removing the directory itself.
  }
  try {
    await FileSystem.unlink(dir);
  } catch {
    // Ignore: the cache is temporary and cleared again on the next sweep.
  }
}
