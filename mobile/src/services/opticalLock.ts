// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// EFF-driven optical lock helpers for the lean September glint pipeline.
// Pure functions only: no React Native imports, so Jest can cover them directly.

/** Possible-marker hold. September used 600 ms; EFF asked for a 1.5-2.5 s hold. */
export const POSSIBLE_HOLD_MS = 1800;

/**
 * Lock-memory coast hold after the glint disappears. September coasted for
 * 900 ms. EFF asked for about 2.2 s so the reticle does not drop immediately.
 */
export const LOCK_MEMORY_HOLD_MS = 2200;

/**
 * Maximum age of a remembered lock. September already kept 5200 ms, which is
 * longer than the 2.2 s coast, so this stays at the September value.
 */
export const LOCK_MEMORY_MAX_MS = 5200;

/** Reference analysis frame used to compare blob areas across resolutions. */
export const LENS_AREA_REFERENCE_WIDTH = 360;
export const LENS_AREA_REFERENCE_HEIGHT = 480;

/**
 * Normalized strong-lock blob area (360x480 reference pixels).
 * September required 10 (passive) or 12 (illuminated) raw pixels, and the
 * December pipeline used a rigid area >= 8 gate. Distant lens glints are often
 * one detector cell, so the strong gate is lowered while streak, score and
 * circularity still have to pass.
 */
export const STRONG_LOCK_MIN_NORMALIZED_AREA = {
  passive: 3.5,
  illuminated: 4,
} as const;

/** Frame-to-frame normalized movement that counts as a rapid pan. */
export const RAPID_PAN_MOVEMENT = 0.12;

export const RAPID_PAN_SUSTAIN_FRAMES = 4;

export function nextRapidPanFrames(
  previous: number,
  emaMovement: number,
  stableFrames: number,
): number {
  return isRapidPan(emaMovement, stableFrames) ? previous + 1 : 0;
}

export type LockThresholds = {
  visibleStreak: number;
  visibleScore: number;
  strongStreak: number;
  strongScore: number;
  strongCircularity: number;
};

export function lockThresholds(
  mode: 'lens' | 'ir',
  torchActive: boolean,
  sensitivity: 'low' | 'normal' | 'high',
): LockThresholds {
  const isPassiveLens = mode === 'lens' && !torchActive;
  const isIlluminatedLens = mode === 'lens' && torchActive;

  if (isPassiveLens && sensitivity === 'normal') {
    return {visibleStreak: 2, visibleScore: 0.62, strongStreak: 5, strongScore: 0.74, strongCircularity: 0.40};
  }
  if (isPassiveLens && sensitivity === 'high') {
    return {visibleStreak: 2, visibleScore: 0.50, strongStreak: 4, strongScore: 0.62, strongCircularity: 0.28};
  }
  if (isIlluminatedLens && sensitivity === 'normal') {
    return {visibleStreak: 2, visibleScore: 0.60, strongStreak: 4, strongScore: 0.72, strongCircularity: 0.36};
  }
  if (isIlluminatedLens && sensitivity === 'high') {
    return {visibleStreak: 2, visibleScore: 0.50, strongStreak: 4, strongScore: 0.60, strongCircularity: 0.26};
  }
  if (mode === 'ir' && sensitivity === 'normal') {
    return {visibleStreak: 3, visibleScore: 0.70, strongStreak: 6, strongScore: 0.78, strongCircularity: 0.45};
  }
  if (mode === 'ir' && sensitivity === 'high') {
    return {visibleStreak: 2, visibleScore: 0.58, strongStreak: 5, strongScore: 0.68, strongCircularity: 0.32};
  }

  // Low sensitivity: use normal values but add 1 to strongStreak
  if (isPassiveLens) {
    return {visibleStreak: 2, visibleScore: 0.62, strongStreak: 6, strongScore: 0.74, strongCircularity: 0.40};
  }
  if (isIlluminatedLens) {
    return {visibleStreak: 2, visibleScore: 0.60, strongStreak: 5, strongScore: 0.72, strongCircularity: 0.36};
  }
  // IR low
  return {visibleStreak: 3, visibleScore: 0.70, strongStreak: 7, strongScore: 0.78, strongCircularity: 0.45};
}

export function smoothReticlePosition(
  previous: {x: number; y: number} | null | undefined,
  next: {x: number; y: number},
  alpha = 0.32,
): {x: number; y: number} {
  if (
    !previous ||
    !Number.isFinite(previous.x) ||
    !Number.isFinite(previous.y)
  ) {
    return {x: next.x, y: next.y};
  }
  const blend = Math.min(1, Math.max(0, alpha));
  return {
    x: previous.x * (1 - blend) + next.x * blend,
    y: previous.y * (1 - blend) + next.y * blend,
  };
}

export function normalizedLensBlobArea(
  area: number,
  sourceWidth: number,
  sourceHeight: number,
): number {
  const frame = Math.max(1, sourceWidth * sourceHeight);
  return (
    (area * LENS_AREA_REFERENCE_WIDTH * LENS_AREA_REFERENCE_HEIGHT) / frame
  );
}

export function strongLockMinBlobArea(passiveLens: boolean): number {
  return passiveLens
    ? STRONG_LOCK_MIN_NORMALIZED_AREA.passive
    : STRONG_LOCK_MIN_NORMALIZED_AREA.illuminated;
}

/**
 * True when a lens blob is large enough for a strong lock after scaling its
 * pixel area to the 360x480 reference frame. Callers still require persistence
 * and circularity.
 */
export function meetsStrongLockBlobArea(
  area: number,
  sourceWidth: number,
  sourceHeight: number,
  passiveLens: boolean,
): boolean {
  if (!Number.isFinite(area) || area <= 0) return false;
  const width = sourceWidth > 0 ? sourceWidth : LENS_AREA_REFERENCE_WIDTH;
  const height = sourceHeight > 0 ? sourceHeight : LENS_AREA_REFERENCE_HEIGHT;
  return (
    normalizedLensBlobArea(area, width, height) >=
    strongLockMinBlobArea(passiveLens)
  );
}

/**
 * Rapid panning makes specular highlights jump and spike. Uses the existing
 * frame-to-frame candidate motion (emaMovement). No device-motion sensor is
 * required, so tests and devices without an accelerometer behave the same.
 */
export function isRapidPan(
  emaMovement: number,
  stableFrames: number,
): boolean {
  if (!Number.isFinite(emaMovement)) return false;
  return emaMovement >= RAPID_PAN_MOVEMENT && stableFrames <= 2;
}
