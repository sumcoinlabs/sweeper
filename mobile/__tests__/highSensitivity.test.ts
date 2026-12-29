// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Tests for high-sensitivity optical detection.

import {
  analyzeOpticalLumaPlane,
  analyzeOpticalBgr,
} from '../src/services/lensCv';
import {passesOpticalFilter} from '../src/services/opticalQuality';
import {lockThresholds} from '../src/services/opticalLock';

function buildLumaImage(
  width: number,
  height: number,
  drawFn: (
    pixels: Uint8Array,
    w: number,
    h: number,
    bpr: number,
  ) => void,
): Uint8Array {
  const bytesPerRow = width;
  const pixels = new Uint8Array(bytesPerRow * height);
  // Fill with base brightness
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = 60;
  }
  drawFn(pixels, width, height, bytesPerRow);
  return pixels;
}

function buildBgrImage(
  width: number,
  height: number,
  drawFn: (
    pixels: Uint8Array,
    w: number,
    h: number,
  ) => void,
): Uint8Array {
  const pixels = new Uint8Array(width * height * 3);
  // Fill with base brightness (BGR)
  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i] = 60;
    pixels[i + 1] = 60;
    pixels[i + 2] = 60;
  }
  drawFn(pixels, width, height);
  return pixels;
}

function filledCircle(
  pixels: Uint8Array,
  w: number,
  h: number,
  bpr: number,
  cx: number,
  cy: number,
  radius: number,
  brightness: number,
): void {
  for (let y = Math.max(0, cy - radius); y <= Math.min(h - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(w - 1, cx + radius); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= radius * radius) {
        pixels[y * bpr + x] = brightness;
      }
    }
  }
}

function filledCircleBgr(
  pixels: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  brightness: number,
): void {
  for (let y = Math.max(0, cy - radius); y <= Math.min(h - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(w - 1, cx + radius); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= radius * radius) {
        const offset = (y * w + x) * 3;
        pixels[offset] = brightness;
        pixels[offset + 1] = brightness;
        pixels[offset + 2] = brightness;
      }
    }
  }
}

describe('high-sensitivity lens glint detection', () => {
  it('large bright circle: normal finds nothing or fails filter, high finds it', () => {
    const pixels = buildLumaImage(360, 480, (p, w, h, bpr) => {
      filledCircle(p, w, h, bpr, 180, 180, 24, 245);
    });

    const normalResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360);
    const highResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360, true);

    // Normal should not find a candidate that passes the filter
    if (normalResult.candidate) {
      expect(passesOpticalFilter(normalResult.candidate, 'lens', 'normal')).toBe(false);
    }

    // High should find a candidate that passes the filter
    expect(highResult.candidate).not.toBeNull();
    expect(highResult.candidates.length).toBeGreaterThan(0);
    if (highResult.candidate) {
      expect(passesOpticalFilter(highResult.candidate, 'lens', 'high')).toBe(true);
    }
  });

  it('faint small circle: normal finds nothing, high finds it', () => {
    const pixels = buildLumaImage(360, 480, (p, w, h, bpr) => {
      filledCircle(p, w, h, bpr, 180, 180, 6, 130);
    });

    const normalResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360);
    const highResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360, true);

    // Normal should not find a candidate
    if (normalResult.candidate) {
      expect(passesOpticalFilter(normalResult.candidate, 'lens', 'normal')).toBe(false);
    }

    // High should find it
    expect(highResult.candidate).not.toBeNull();
    expect(highResult.candidates.length).toBeGreaterThan(0);
  });

  it('uniform blank image: high finds nothing', () => {
    const pixels = buildLumaImage(360, 480, () => {});

    const highResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360, true);
    expect(highResult.candidate).toBeNull();
    expect(highResult.candidates.length).toBe(0);
  });

  it('huge bright rectangle: high does not return the whole rectangle', () => {
    const pixels = buildLumaImage(360, 480, (p, w, h, bpr) => {
      // Fill half the image with bright pixels
      for (let y = 0; y < Math.floor(h / 2); y++) {
        for (let x = 0; x < w; x++) {
          p[y * bpr + x] = 245;
        }
      }
    });

    const highResult = analyzeOpticalLumaPlane(pixels, 360, 480, 360, true);
    // Should not find a candidate that looks like a lens glint
    if (highResult.candidate) {
      expect(passesOpticalFilter(highResult.candidate, 'lens', 'high')).toBe(false);
    }
  });

  it('passesOpticalFilter rejects wide flat glare at high sensitivity', () => {
    const wideGlare = {
      x: 0.5,
      y: 0.5,
      score: 0.9,
      area: 500,
      circularity: 0.15,
      fill: 0.1,
      aspect: 4.0,
      peak: 200,
      colorScore: 1,
    };
    expect(passesOpticalFilter(wideGlare, 'lens', 'high')).toBe(false);
  });
});

describe('lockThresholds high is at least as sensitive as normal', () => {
  it('passive lens high has lower or equal thresholds than normal', () => {
    const normal = lockThresholds('lens', false, 'normal');
    const high = lockThresholds('lens', false, 'high');

    expect(high.visibleScore).toBeLessThanOrEqual(normal.visibleScore);
    expect(high.strongScore).toBeLessThanOrEqual(normal.strongScore);
    expect(high.strongCircularity).toBeLessThanOrEqual(normal.strongCircularity);
    expect(high.strongStreak).toBeLessThanOrEqual(normal.strongStreak);
  });

  it('illuminated lens high has lower or equal thresholds than normal', () => {
    const normal = lockThresholds('lens', true, 'normal');
    const high = lockThresholds('lens', true, 'high');

    expect(high.visibleScore).toBeLessThanOrEqual(normal.visibleScore);
    expect(high.strongScore).toBeLessThanOrEqual(normal.strongScore);
    expect(high.strongCircularity).toBeLessThanOrEqual(normal.strongCircularity);
    expect(high.strongStreak).toBeLessThanOrEqual(normal.strongStreak);
  });

  it('IR high has lower or equal thresholds than normal', () => {
    const normal = lockThresholds('ir', false, 'normal');
    const high = lockThresholds('ir', false, 'high');

    expect(high.visibleScore).toBeLessThanOrEqual(normal.visibleScore);
    expect(high.strongScore).toBeLessThanOrEqual(normal.strongScore);
    expect(high.strongCircularity).toBeLessThanOrEqual(normal.strongCircularity);
    expect(high.strongStreak).toBeLessThanOrEqual(normal.strongStreak);
  });
});