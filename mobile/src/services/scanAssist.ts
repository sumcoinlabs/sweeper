// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
/**
 * Pure helpers for the camera scanner: AI input letterboxing, the AI + glint
 * "possible camera" band, zoom clamping, range-aware lens blob sizing and the
 * short on-screen guidance lines. No React Native imports, so all of this is
 * unit-testable.
 */

// ---------------------------------------------------------------------------
// AI input: letterbox to a square model input without squashing the photo.
// ---------------------------------------------------------------------------

/** Grey padding value used by D-FINE/YOLO-style letterboxing (114/255). */
export const LETTERBOX_PAD_VALUE = 114 / 255;

export type LetterboxPlan = {
  /** Square model input size, e.g. 640. */
  size: number;
  /** Source pixels -> model pixels. */
  scale: number;
  /** Resized image size inside the square (aspect ratio preserved). */
  width: number;
  height: number;
  /** Padding before the image on each axis (centered). */
  padX: number;
  padY: number;
};

export function letterboxPlan(
  sourceWidth: number,
  sourceHeight: number,
  size = 640,
): LetterboxPlan {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new Error(`Invalid image size ${sourceWidth}x${sourceHeight}`);
  }
  const scale = Math.min(size / sourceWidth, size / sourceHeight);
  const width = Math.max(1, Math.min(size, Math.round(sourceWidth * scale)));
  const height = Math.max(1, Math.min(size, Math.round(sourceHeight * scale)));
  return {
    size,
    scale,
    width,
    height,
    padX: Math.floor((size - width) / 2),
    padY: Math.floor((size - height) / 2),
  };
}

export type NormalizedBox = {cx: number; cy: number; w: number; h: number};

/**
 * Maps a model box (normalized cx,cy,w,h over the square input) back to the
 * source photo (normalized over the photo). Returns null when the box center
 * falls in the padding, so padding can never produce a detection.
 */
export function letterboxBoxToSource(
  plan: LetterboxPlan,
  box: NormalizedBox,
): NormalizedBox | null {
  const px = box.cx * plan.size - plan.padX;
  const py = box.cy * plan.size - plan.padY;
  if (px < 0 || py < 0 || px > plan.width || py > plan.height) return null;
  return {
    cx: px / plan.width,
    cy: py / plan.height,
    w: (box.w * plan.size) / plan.width,
    h: (box.h * plan.size) / plan.height,
  };
}

/** Channel byte offsets [r, g, b] and bytes per pixel for raw pixel formats. */
export const PIXEL_ORDER: Record<string, [number, number, number, number]> = {
  RGBA: [0, 1, 2, 4],
  BGRA: [2, 1, 0, 4],
  ARGB: [1, 2, 3, 4],
  ABGR: [3, 2, 1, 4],
  RGB: [0, 1, 2, 3],
  BGR: [2, 1, 0, 3],
};

/**
 * Builds a CHW float tensor (values 0..1) of plan.size x plan.size from an
 * already aspect-correct resized image (plan.width x plan.height), padding the
 * rest with grey. Handles row padding in the source buffer.
 */
export function fillLetterboxTensor(
  pixels: Uint8Array,
  plan: LetterboxPlan,
  order: [number, number, number, number],
): Float32Array {
  const {size, width, height, padX, padY} = plan;
  const bpp = order[3];
  const minBytes = width * height * bpp;
  if (pixels.length < minBytes) {
    throw new Error(`Pixel buffer too small: ${pixels.length} < ${minBytes}`);
  }
  const rowBytes =
    pixels.length % height === 0 && pixels.length / height >= width * bpp
      ? pixels.length / height
      : width * bpp;
  const plane = size * size;
  const input = new Float32Array(plane * 3);
  input.fill(LETTERBOX_PAD_VALUE);
  for (let y = 0; y < height; y += 1) {
    const row = y * rowBytes;
    const outRow = (y + padY) * size + padX;
    for (let x = 0; x < width; x += 1) {
      const offset = row + x * bpp;
      const i = outRow + x;
      input[i] = pixels[offset + order[0]] / 255;
      input[plane + i] = pixels[offset + order[1]] / 255;
      input[plane * 2 + i] = pixels[offset + order[2]] / 255;
    }
  }
  return input;
}

/** Centered crop rectangle (startX, startY, endX, endY) keeping a fraction of each side. */
export function centerCropRect(
  width: number,
  height: number,
  fraction = 0.5,
): {startX: number; startY: number; endX: number; endY: number} {
  const f = Math.min(1, Math.max(0.1, fraction));
  const cw = Math.max(1, Math.round(width * f));
  const ch = Math.max(1, Math.round(height * f));
  const startX = Math.floor((width - cw) / 2);
  const startY = Math.floor((height - ch) / 2);
  return {startX, startY, endX: startX + cw, endY: startY + ch};
}

// ---------------------------------------------------------------------------
// Objects365 class mapping (verified against the D-FINE obj365 config).
// ---------------------------------------------------------------------------

/**
 * Objects365 category ids are 1-based (1 = Person). D-FINE's obj365 config
 * trains with num_classes 366 and remap_mscoco_category False, so logit index
 * == category id and index 0 is unused. A 365-wide export is 0-based, so the
 * index is id - 1. Camera = id 64, Surveillance Camera = id 139.
 */
export const OBJ365_CAMERA_ID = 64;
export const OBJ365_SURVEILLANCE_CAMERA_ID = 139;

export function obj365LogitIndex(categoryId: number, classes: number): number {
  return classes === 365 ? categoryId - 1 : categoryId;
}

// ---------------------------------------------------------------------------
// AI score + lens glint: "possible camera" band.
// ---------------------------------------------------------------------------

export const AI_BAND_CONFIG = {
  /** AI alone at or above this (below the cutoff) reads as possible. */
  possibleAlone: 0.3,
  /** AI at or above this plus a strong recent glint reads as possible. */
  possibleWithGlint: 0.25,
  /** How recent a strong glint must be to count. */
  glintRecentMs: 6000,
};

export type AiBand = 'likely' | 'possible' | 'none';

export type AiBandResult = {
  band: AiBand;
  glintAssisted: boolean;
  title: string;
  message: string;
};

export function aiGlintBand(input: {
  aiScore: number;
  /** The detector's confident cutoff (0.80 in mobile, 0.45 in the overlay). */
  cutoff: number;
  /** ms since the last strong lens glint, or null if none was seen. */
  strongGlintAgoMs: number | null;
  config?: typeof AI_BAND_CONFIG;
}): AiBandResult {
  const config = input.config ?? AI_BAND_CONFIG;
  const score = Number.isFinite(input.aiScore) ? input.aiScore : 0;
  const glint =
    input.strongGlintAgoMs != null &&
    input.strongGlintAgoMs >= 0 &&
    input.strongGlintAgoMs <= config.glintRecentMs;

  if (score >= input.cutoff) {
    return {
      band: 'likely',
      glintAssisted: false,
      title: 'LIKELY CAMERA',
      message:
        'Likely camera here. Look at this object up close and check it in person. This is not proof on its own.',
    };
  }
  if (score >= config.possibleAlone || (glint && score >= config.possibleWithGlint)) {
    return {
      band: 'possible',
      glintAssisted: glint,
      title: 'POSSIBLE CAMERA',
      message: glint
        ? 'Possible camera, take a closer look. The photos and the bright reflection both point here. Move closer or zoom in and check the object in person.'
        : 'Possible camera, take a closer look. Move closer or zoom in and check the object in person.',
    };
  }
  return {
    band: 'none',
    glintAssisted: false,
    title: 'NOTHING CLEAR',
    message: glint
      ? "The photos didn't show a clear camera, but a bright reflection was seen. Get closer or zoom in and try again."
      : "No camera stood out in these photos. That doesn't mean the room is clear, so keep scanning.",
  };
}

// ---------------------------------------------------------------------------
// Zoom.
// ---------------------------------------------------------------------------

export const ZOOM_PRESETS = [1, 2, 4] as const;
export const ZOOM_STEP_FACTOR = 1.25;

export function clampZoom(zoom: number, minZoom: number, maxZoom: number): number {
  const lo = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : 1;
  const hi = Number.isFinite(maxZoom) && maxZoom >= lo ? maxZoom : lo;
  if (!Number.isFinite(zoom)) return lo;
  return Math.min(hi, Math.max(lo, zoom));
}

export function stepZoom(
  zoom: number,
  direction: 1 | -1,
  minZoom: number,
  maxZoom: number,
): number {
  const next = direction > 0 ? zoom * ZOOM_STEP_FACTOR : zoom / ZOOM_STEP_FACTOR;
  return clampZoom(Math.round(next * 100) / 100, minZoom, maxZoom);
}

/** Pinch: scale the zoom at gesture start by the finger-distance ratio. */
export function pinchZoom(
  startZoom: number,
  startDistance: number,
  distance: number,
  minZoom: number,
  maxZoom: number,
): number {
  if (!(startDistance > 0) || !(distance > 0)) {
    return clampZoom(startZoom, minZoom, maxZoom);
  }
  return clampZoom(startZoom * (distance / startDistance), minZoom, maxZoom);
}

export function zoomLabel(zoom: number): string {
  const rounded = Math.round(zoom * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}x`;
}

// ---------------------------------------------------------------------------
// Range: lens blob sizing that scales with the analysis resolution.
// ---------------------------------------------------------------------------

/** Lens-candidate areas are normalized to a 360x480 frame (see lensCv). */
export const LENS_AREA_REFERENCE = 360 * 480;

/** Normalized area of one detector grid cell. */
export function lensCellArea(width: number, height: number, step: number): number {
  return (step * step * LENS_AREA_REFERENCE) / Math.max(1, width * height);
}

/** Grid step the luma lens detector uses for a frame (finer = more range). */
export function lensGridStep(width: number, height: number, divisor: number): number {
  return Math.max(2, Math.floor(Math.min(width, height) / divisor));
}

/**
 * Smallest lens blob that may show as a *possible* glint: the old fixed 8, or
 * one grid cell when the frame is finer, so a distant lens is not dropped just
 * because the analysis resolution went up. Strong still needs more.
 */
export function minLensBlobArea(
  width: number,
  height: number,
  step: number,
  base = 8,
): number {
  return Math.min(base, lensCellArea(width, height, step) * 0.9);
}

// ---------------------------------------------------------------------------
// On-screen guidance.
// ---------------------------------------------------------------------------

export type GuidanceState = 'scanning' | 'glint' | 'capturing' | 'result';

export function guidanceText(
  state: GuidanceState,
  zoom = 1,
  /** true when the AI check runs automatically (no button to tap). */
  autoAi = false,
): string {
  switch (state) {
    case 'glint':
      return autoAi
        ? 'Bright spot seen. Hold steady on it for a moment.'
        : 'Bright spot seen. Hold steady, then tap AI PHOTO CHECK.';
    case 'capturing':
      return 'Hold still while 3 photos are taken.';
    case 'result':
      return 'Check the result, then walk closer to look.';
    default:
      return zoom < 1.9
        ? 'Slowly pan across the room. Hold steady 8–10 feet from suspicious objects.'
        : 'Zoomed in. Pan slowly and hold steady on suspicious objects.';
  }
}

// ---------------------------------------------------------------------------
// Photo orientation (Android decodes JPEG pixels without applying EXIF).
// ---------------------------------------------------------------------------
/* eslint-disable no-bitwise -- binary EXIF/base64 parsing */

/** Reads the EXIF Orientation tag (1..8) from the start of a JPEG; 1 if absent. */
export function jpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) return 1;
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) return 1;
    const start = offset + 4;
    if (
      marker === 0xe1 &&
      start + 14 <= bytes.length &&
      bytes[start] === 0x45 &&
      bytes[start + 1] === 0x78 &&
      bytes[start + 2] === 0x69 &&
      bytes[start + 3] === 0x66 &&
      bytes[start + 4] === 0 &&
      bytes[start + 5] === 0
    ) {
      const tiff = start + 6;
      const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
      const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
      if (!little && !big) return 1;
      const u16 = (at: number) =>
        little ? bytes[at] | (bytes[at + 1] << 8) : (bytes[at] << 8) | bytes[at + 1];
      const u32 = (at: number) =>
        little
          ? (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0
          : ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 > bytes.length) return 1;
      const entries = u16(ifd);
      for (let i = 0; i < entries; i += 1) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > bytes.length) return 1;
        if (u16(entry) === 0x0112) {
          const value = u16(entry + 8);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
      return 1;
    }
    offset = start + length - 2;
  }
  return 1;
}

/** Clockwise degrees to rotate raw pixels upright for an EXIF orientation. */
export function exifOrientationDegrees(orientation: number): number {
  switch (orientation) {
    case 3:
    case 4:
      return 180;
    case 5:
    case 6:
      return 90;
    case 7:
    case 8:
      return 270;
    default:
      return 0;
  }
}

/** Decodes base64 to bytes without relying on Buffer. */
export function base64ToBytes(value: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = value.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (let i = 0; i < clean.length; i += 1) {
    buffer = (buffer << 6) | alphabet.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index] = (buffer >> bits) & 0xff;
      index += 1;
    }
  }
  return out.subarray(0, index);
}
/* eslint-enable no-bitwise */
