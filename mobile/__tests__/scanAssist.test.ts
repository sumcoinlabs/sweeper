// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  AI_BAND_CONFIG,
  aiGlintBand,
  centerCropRect,
  clampZoom,
  exifOrientationDegrees,
  fillLetterboxTensor,
  guidanceText,
  jpegExifOrientation,
  LETTERBOX_PAD_VALUE,
  letterboxBoxToSource,
  letterboxPlan,
  lensCellArea,
  lensGridStep,
  minLensBlobArea,
  obj365LogitIndex,
  OBJ365_CAMERA_ID,
  OBJ365_SURVEILLANCE_CAMERA_ID,
  pinchZoom,
  PIXEL_ORDER,
  base64ToBytes,
  stepZoom,
  zoomLabel,
} from '../src/services/scanAssist';

describe('letterbox', () => {
  it('fits a 4:3 portrait photo into 640 without squashing', () => {
    const plan = letterboxPlan(3024, 4032, 640);
    expect(plan.height).toBe(640);
    expect(plan.width).toBe(480);
    expect(plan.padX).toBe(80);
    expect(plan.padY).toBe(0);
    expect(plan.width / plan.height).toBeCloseTo(3024 / 4032, 2);
  });

  it('fits a landscape photo with vertical padding', () => {
    const plan = letterboxPlan(1920, 1080, 640);
    expect(plan.width).toBe(640);
    expect(plan.height).toBe(360);
    expect(plan.padY).toBe(140);
  });

  it('rejects invalid sizes', () => {
    expect(() => letterboxPlan(0, 100)).toThrow();
  });

  it('maps boxes back to the photo and drops boxes in the padding', () => {
    const plan = letterboxPlan(3024, 4032, 640);
    const mapped = letterboxBoxToSource(plan, {cx: 0.5, cy: 0.5, w: 0.1, h: 0.1});
    expect(mapped!.cx).toBeCloseTo(0.5);
    expect(mapped!.cy).toBeCloseTo(0.5);
    expect(mapped!.w).toBeCloseTo((0.1 * 640) / 480);
    expect(letterboxBoxToSource(plan, {cx: 0.05, cy: 0.5, w: 0.02, h: 0.02})).toBeNull();
  });

  it('fills the tensor with image pixels and grey padding', () => {
    const plan = letterboxPlan(2, 1, 4); // 4x2 image area, padY 1
    const pixels = new Uint8Array(4 * 2 * 4).fill(255);
    const input = fillLetterboxTensor(pixels, plan, PIXEL_ORDER.RGBA);
    expect(input.length).toBe(3 * 16);
    expect(input[0]).toBeCloseTo(LETTERBOX_PAD_VALUE);
    expect(input[4]).toBe(1);
    expect(input[16 + 4]).toBe(1);
    expect(input[15]).toBeCloseTo(LETTERBOX_PAD_VALUE);
  });

  it('builds a centered crop', () => {
    expect(centerCropRect(1280, 960, 0.5)).toEqual({startX: 320, startY: 240, endX: 960, endY: 720});
  });
});

describe('Objects365 class mapping', () => {
  it('uses 1-based ids for 366-wide D-FINE output and 0-based for 365', () => {
    expect(obj365LogitIndex(OBJ365_CAMERA_ID, 366)).toBe(64);
    expect(obj365LogitIndex(OBJ365_SURVEILLANCE_CAMERA_ID, 366)).toBe(139);
    expect(obj365LogitIndex(OBJ365_CAMERA_ID, 365)).toBe(63);
    expect(obj365LogitIndex(OBJ365_SURVEILLANCE_CAMERA_ID, 365)).toBe(138);
  });
});

describe('aiGlintBand', () => {
  it('shows 0.37 plus a strong glint as a possible camera', () => {
    const band = aiGlintBand({aiScore: 0.37, cutoff: 0.8, strongGlintAgoMs: 1200});
    expect(band.band).toBe('possible');
    expect(band.message.startsWith('Possible camera, take a closer look')).toBe(true);
    expect(band.message).not.toMatch(/0\.\d/);
  });

  it('accepts 0.30 alone and 0.25 only with a recent strong glint', () => {
    expect(aiGlintBand({aiScore: 0.3, cutoff: 0.8, strongGlintAgoMs: null}).band).toBe('possible');
    expect(aiGlintBand({aiScore: 0.27, cutoff: 0.8, strongGlintAgoMs: null}).band).toBe('none');
    expect(aiGlintBand({aiScore: 0.27, cutoff: 0.8, strongGlintAgoMs: 500}).band).toBe('possible');
    expect(
      aiGlintBand({aiScore: 0.27, cutoff: 0.8, strongGlintAgoMs: AI_BAND_CONFIG.glintRecentMs + 1}).band,
    ).toBe('none');
    expect(aiGlintBand({aiScore: 0.2, cutoff: 0.8, strongGlintAgoMs: 100}).band).toBe('none');
  });

  it('keeps the cutoff as likely', () => {
    expect(aiGlintBand({aiScore: 0.85, cutoff: 0.8, strongGlintAgoMs: null}).band).toBe('likely');
    expect(aiGlintBand({aiScore: 0.5, cutoff: 0, strongGlintAgoMs: null}).band).toBe('likely');
    expect(aiGlintBand({aiScore: 0.95, cutoff: Number.POSITIVE_INFINITY, strongGlintAgoMs: null}).band).toBe('possible');
  });
});

describe('zoom', () => {
  it('clamps to the device range', () => {
    expect(clampZoom(0.5, 1, 8)).toBe(1);
    expect(clampZoom(20, 1, 8)).toBe(8);
    expect(clampZoom(3, 1, 8)).toBe(3);
    expect(clampZoom(Number.NaN, 1, 8)).toBe(1);
    expect(clampZoom(2, 1, 0.5)).toBe(1);
  });

  it('steps and pinches within the range', () => {
    expect(stepZoom(2, 1, 1, 8)).toBe(2.5);
    expect(stepZoom(1, -1, 1, 8)).toBe(1);
    expect(stepZoom(8, 1, 1, 8)).toBe(8);
    expect(pinchZoom(2, 100, 200, 1, 8)).toBe(4);
    expect(pinchZoom(2, 100, 10, 1, 8)).toBe(1);
    expect(pinchZoom(2, 0, 200, 1, 8)).toBe(2);
  });

  it('labels zoom plainly', () => {
    expect(zoomLabel(2)).toBe('2x');
    expect(zoomLabel(2.54)).toBe('2.5x');
  });
});

describe('range sizing', () => {
  it('keeps one grid cell visible at the finer 300x400 lens frame', () => {
    const step = lensGridStep(300, 400, 115);
    expect(step).toBe(2);
    expect(lensCellArea(300, 400, step)).toBeCloseTo(5.76);
    expect(minLensBlobArea(300, 400, step)).toBeCloseTo(5.184);
    // Old 200x266 frame: one cell is already above 8, so the old minimum stays.
    expect(minLensBlobArea(200, 266, lensGridStep(200, 266, 115))).toBe(8);
  });
});

describe('photo orientation', () => {
  function jpegWithOrientation(value: number, little = false): Uint8Array {
    const tiff = little
      ? [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, value, 0, 0, 0]
      : [0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const len = app1.length + 2;
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda]);
  }

  it('reads EXIF orientation in both byte orders', () => {
    expect(jpegExifOrientation(jpegWithOrientation(6))).toBe(6);
    expect(jpegExifOrientation(jpegWithOrientation(8, true))).toBe(8);
    expect(jpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toBe(1);
    expect(jpegExifOrientation(new Uint8Array([1, 2, 3]))).toBe(1);
  });

  it('maps orientation to clockwise degrees', () => {
    expect(exifOrientationDegrees(1)).toBe(0);
    expect(exifOrientationDegrees(6)).toBe(90);
    expect(exifOrientationDegrees(3)).toBe(180);
    expect(exifOrientationDegrees(8)).toBe(270);
  });

  it('decodes base64', () => {
    expect(Array.from(base64ToBytes('/9j/4Q=='))).toEqual([0xff, 0xd8, 0xff, 0xe1]);
  });
});

describe('guidance', () => {
  it('uses short plain lines per state', () => {
    expect(guidanceText('scanning')).toContain('Slowly pan across the room');
    expect(guidanceText('scanning')).toContain('8–10 feet');
    expect(guidanceText('glint')).toContain('tap AI PHOTO CHECK');
    expect(guidanceText('glint', 1, true)).not.toContain('tap');
    expect(guidanceText('capturing')).toContain('3 photos');
    for (const state of ['scanning', 'glint', 'capturing', 'result'] as const) {
      expect(guidanceText(state).length).toBeLessThan(90);
    }
  });
});
