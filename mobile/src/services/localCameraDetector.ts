// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {scanInfo, scanWarn} from './scanLog';
// SAFETEED_DFINE_OBJ365_MSORT_V4
// Offline D-FINE Objects365 object recognition.

import * as ort from 'onnxruntime-react-native';
import {loadImage} from 'react-native-nitro-image';
import {Dirs, FileSystem} from 'react-native-file-access';
import {Platform} from 'react-native';
import {errorMessage, retryWithBackoff, withTimeout} from './reliability';

const INFERENCE_TIMEOUT_MS = 45000;

export type CameraClue = {
  score: number;
  label: string;
};

const MODEL_FILE = 'safeteed_dfine_obj365.onnx';

let cachedSession:
  Promise<ort.InferenceSession> | null = null;

async function getModel():
  Promise<ort.InferenceSession> {

  if (!cachedSession) {
    cachedSession = (async () => {
      let path =
        `${Dirs.MainBundleDir}/${MODEL_FILE}`;

      if (Platform.OS === 'android') {
        path = `${Dirs.CacheDir}/${MODEL_FILE}`;

        if (!(await FileSystem.exists(path))) {
          // Copy to a temp name first so an interrupted copy never leaves a
          // truncated model at the final path.
          const temp = `${path}.partial`;

          try {
            if (await FileSystem.exists(temp)) {
              await FileSystem.unlink(temp);
            }
          } catch {}

          await FileSystem.cpAsset(
            MODEL_FILE,
            temp,
          );
          await FileSystem.mv(temp, path);
        }
      }

      if (!(await FileSystem.exists(path))) {
        throw new Error(
          `Bundled model missing: ${path}`,
        );
      }

      scanInfo(`[Safeteed][AI][MODEL] initializing: ${path}`);
      const session = await ort.InferenceSession.create(
        path,
        {
          executionProviders: ['cpu'],
          intraOpNumThreads: 2,
        },
      );

      scanInfo(
        `[Safeteed][AI][MODEL] loaded inputs=${session.inputNames.join(',')} outputs=${session.outputNames.join(',')}`
      );

      return session;
    })().catch(async error => {
      cachedSession = null;
      scanWarn(
        '[Safeteed][AI][MODEL] load failed:',
        errorMessage(error),
      );

      if (Platform.OS === 'android') {
        // A corrupt cached copy would otherwise fail every later load.
        try {
          await FileSystem.unlink(`${Dirs.CacheDir}/${MODEL_FILE}`);
        } catch {}
      }

      throw error;
    });
  }

  return cachedSession;
}

export async function recognizeCamerasOffline(
  capture: () => Promise<string>,
  reportScore?: (score: number, label: string) => void,
): Promise<CameraClue | null> {

  // One automatic retry: a failed load clears the cache (and on Android the
  // copied asset), so the second attempt starts from a clean state.
  const session = await retryWithBackoff(() => getModel(), {
    attempts: 2,
    baseMs: 400,
    maxMs: 1500,
  });
  let photo = '';

  try {
    photo = await capture();

    const image = await loadImage({
      filePath: photo.replace(/^file:\/\//, ''),
    });

    const resized = await image.resizeAsync(
      640,
      640,
    );

    const raw = await resized.toRawPixelData();
    const pixels = new Uint8Array(raw.buffer);
    const fmt = String(raw.pixelFormat).toUpperCase();

    const order: Record<string, number[]> = {
      RGBA: [0, 1, 2, 4],
      BGRA: [2, 1, 0, 4],
      ARGB: [1, 2, 3, 4],
      ABGR: [3, 2, 1, 4],
      RGB: [0, 1, 2, 3],
      BGR: [2, 1, 0, 3],
    };

    const channel = order[fmt];
    const planeSize = 640 * 640;

    if (
      !channel ||
      pixels.length !== planeSize * channel[3]
    ) {
      throw new Error(
        `Unknown pixel format ${fmt}: ` +
        `${pixels.length} bytes`,
      );
    }

    const input =
      new Float32Array(planeSize * 3);

    for (let i = 0; i < planeSize; i++) {
      const offset = i * channel[3];

      input[i] =
        pixels[offset + channel[0]] / 255;

      input[planeSize + i] =
        pixels[offset + channel[1]] / 255;

      input[planeSize * 2 + i] =
        pixels[offset + channel[2]] / 255;
    }

    const inputName = session.inputNames[0];

    if (!inputName) {
      throw new Error('Offline model has no inputs.');
    }

    const results = await withTimeout(
      session.run({
        [inputName]: new ort.Tensor(
          'float32',
          input,
          [1, 3, 640, 640],
        ),
      }),
      INFERENCE_TIMEOUT_MS,
      'Offline model inference',
    );

    const logitName = session.outputNames.find(
      x => /logits/i.test(x),
    );

    const boxName = session.outputNames.find(
      x => /boxes/i.test(x),
    );

    if (!logitName || !boxName) {
      throw new Error(
        `Unknown D-FINE outputs: ` +
        session.outputNames.join(', '),
      );
    }

    const logit = results[logitName];
    const boxes = results[boxName];

    const scores = logit.data as Float32Array;
    const rects = boxes.data as Float32Array;

    const count =
      logit.dims[logit.dims.length - 2];

    const classes =
      logit.dims[logit.dims.length - 1];

    if (
      count < 1 ||
      count > 500 ||
      classes < 365 ||
      classes > 367 ||
      scores.length < count * classes ||
      rects.length < count * 4
    ) {
      throw new Error(
        `Unexpected D-FINE dimensions: ` +
        logit.dims.join('x'),
      );
    }

    // Objects365 camera classes:
    // 64 = Camera
    // 139 = Surveillance Camera
    // Some exports omit background class 0.

    const shift = classes === 365 ? 1 : 0;

    let best = 0;
    let label = '';

    for (let i = 0; i < count; i++) {
      const w = rects[i * 4 + 2];
      const h = rects[i * 4 + 3];

      if (
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0
      ) {
        continue;
      }

      const targets = [
        [139, 'Surveillance camera'],
        [64, 'Camera'],
      ] as const;

      for (const [id, text] of targets) {
        const value =
          scores[i * classes + id - shift];

        const confidence =
          1 / (1 + Math.exp(-value));

        if (confidence > best) {
          best = confidence;
          label = text;
        }
      }
    }

    scanInfo(
      `[Safeteed][AI][RAW] proposals=${count} classes=${classes} bestCameraScore=${best.toFixed(4)} label=${label || 'none'}`
    );

    reportScore?.(best, label);
    // Conservative cutoff. Raw scores are not calibrated probabilities.
    return best >= 0.80
      ? {score: best, label}
      : null;

  } finally {
    if (photo) {
      try {
        await FileSystem.unlink(
          photo.replace(/^file:\/\//, ''),
        );
      } catch (err) {
        scanWarn(
          '[Safeteed] Scan-photo cleanup failed:',
          err,
        );
      }
    }
  }
}
