import {
  LOCK_MEMORY_HOLD_MS,
  LOCK_MEMORY_MAX_MS,
  POSSIBLE_HOLD_MS,
  isRapidPan,
  meetsStrongLockBlobArea,
  normalizedLensBlobArea,
  nextRapidPanFrames,
  smoothReticlePosition,
} from '../src/services/opticalLock';

describe('reticle smoothing and hold', () => {
  it('holds a possible marker for 1.8 s and coasts lock memory for 2.2 s', () => {
    expect(POSSIBLE_HOLD_MS).toBe(1800);
    expect(LOCK_MEMORY_HOLD_MS).toBe(2200);
    expect(POSSIBLE_HOLD_MS).toBeGreaterThanOrEqual(1500);
    expect(POSSIBLE_HOLD_MS).toBeLessThanOrEqual(2500);
    expect(LOCK_MEMORY_HOLD_MS).toBeGreaterThanOrEqual(1500);
    expect(LOCK_MEMORY_HOLD_MS).toBeLessThanOrEqual(2500);
    expect(LOCK_MEMORY_MAX_MS).toBeGreaterThanOrEqual(LOCK_MEMORY_HOLD_MS);
  });

  it('interpolates the reticle instead of jumping to the new point', () => {
    const smoothed = smoothReticlePosition({x: 0.2, y: 0.4}, {x: 0.6, y: 0.8}, 0.25);
    expect(smoothed.x).toBeCloseTo(0.3);
    expect(smoothed.y).toBeCloseTo(0.5);
    expect(smoothReticlePosition(null, {x: 0.6, y: 0.8})).toEqual({x: 0.6, y: 0.8});
  });
});

describe('scaled strong-lock blob area', () => {
  it('lets a small distant lens glint pass the strong-lock area gate', () => {
    // One detector cell on the 360x480 lens frame is about 9 px, but a distant
    // glint can be smaller than the old rigid 8/10/12 gates.
    expect(meetsStrongLockBlobArea(4, 360, 480, true)).toBe(true);
    expect(meetsStrongLockBlobArea(5, 360, 480, false)).toBe(true);
    expect(meetsStrongLockBlobArea(2, 360, 480, true)).toBe(false);
  });

  it('scales the area gate with analysis resolution', () => {
    // Same physical glint covers 4x the pixels when both dimensions double.
    expect(normalizedLensBlobArea(16, 720, 960)).toBeCloseTo(4);
    expect(meetsStrongLockBlobArea(16, 720, 960, true)).toBe(true);
    expect(meetsStrongLockBlobArea(8, 720, 960, true)).toBe(false);
  });
});

describe('motion steadiness', () => {
  it('treats rapid frame-to-frame movement as a pan and ignores steady frames', () => {
    expect(isRapidPan(0.08, 0)).toBe(false);
    expect(isRapidPan(0.05, 2)).toBe(false);
    expect(isRapidPan(0.15, 0)).toBe(true);
    expect(isRapidPan(0.15, 2)).toBe(true);
    expect(isRapidPan(0.05, 4)).toBe(false);
    expect(isRapidPan(0.012, 0)).toBe(false);
    expect(isRapidPan(Number.NaN, 0)).toBe(false);
    expect(nextRapidPanFrames(0, 0.15, 0)).toBe(1);
    expect(nextRapidPanFrames(2, 0.15, 0)).toBe(3);
    expect(nextRapidPanFrames(3, 0.05, 0)).toBe(0);
  });
});
