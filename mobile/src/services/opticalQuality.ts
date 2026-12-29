// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// False-positive filters for Lens Glint and IR Check.
// These only reject shapes that look like wide glare or broad ambient light.
// They do not prove a highlighted point is a camera.

import {Platform} from 'react-native';
import type {OpticalCandidate, OpticalMode} from './lensCv';

export type OpticalSensitivity = 'low' | 'normal' | 'high';

export const SENSITIVITY_ORDER: OpticalSensitivity[] = ['low', 'normal', 'high'];

type ShapeLimits = {
  minCircularity: number;
  minAspect: number;
  maxAspect: number;
  minFill: number;
  maxArea: number;
  minColor: number;
};

const LENS_LIMITS: Record<OpticalSensitivity, ShapeLimits> = {
  low: {minCircularity: 0.42, minAspect: 0.58, maxAspect: 1.7, minFill: 0.28, maxArea: 110, minColor: 0},
  normal: {minCircularity: 0.28, minAspect: 0.48, maxAspect: 2.1, minFill: 0.2, maxArea: 160, minColor: 0},
  high: {minCircularity: 0.22, minAspect: 0.4, maxAspect: 2.45, minFill: 0.16, maxArea: 2880, minColor: 0},
};

const IR_LIMITS: Record<OpticalSensitivity, ShapeLimits> = {
  low: {minCircularity: 0.46, minAspect: 0.55, maxAspect: 1.8, minFill: 0.3, maxArea: 80, minColor: 0.5},
  normal: {minCircularity: 0.34, minAspect: 0.45, maxAspect: 2.2, minFill: 0.22, maxArea: 120, minColor: 0.38},
  high: {minCircularity: 0.26, minAspect: 0.38, maxAspect: 2.6, minFill: 0.16, maxArea: 1120, minColor: 0.3},
};

export function nextSensitivity(current: OpticalSensitivity): OpticalSensitivity {
  const index = SENSITIVITY_ORDER.indexOf(current);
  return SENSITIVITY_ORDER[(index + 1) % SENSITIVITY_ORDER.length];
}

export function sensitivityLabel(value: OpticalSensitivity): string {
  if (value === 'low') return 'Sensitivity: Low';
  if (value === 'high') return 'Sensitivity: High';
  return 'Sensitivity: Normal';
}

/** Wide or flat bright patches (windows, lamps, mirror glare) rather than a compact dot. */
export function isWideFlatGlare(
  candidate: Pick<OpticalCandidate, 'aspect' | 'circularity' | 'fill'>,
  limits: Pick<ShapeLimits, 'minAspect' | 'maxAspect' | 'minCircularity' | 'minFill'> = LENS_LIMITS.normal,
): boolean {
  if (!Number.isFinite(candidate.aspect) || !Number.isFinite(candidate.circularity)) return true;
  if (candidate.aspect < limits.minAspect || candidate.aspect > limits.maxAspect) return true;
  if (candidate.circularity < limits.minCircularity) return true;
  if (candidate.fill < limits.minFill) return true;
  return false;
}

export function passesOpticalFilter(
  candidate: OpticalCandidate,
  mode: OpticalMode,
  sensitivity: OpticalSensitivity = 'normal',
): boolean {
  const limits = mode === 'ir' ? IR_LIMITS[sensitivity] : LENS_LIMITS[sensitivity];
  if (candidate.area > limits.maxArea) return false;
  if (isWideFlatGlare(candidate, limits)) return false;
  if (mode === 'ir' && candidate.colorScore < limits.minColor) return false;
  return true;
}

export type SignalQuality = 'none' | 'weak' | 'possible' | 'strong';

export function opticalSignalQuality(input: {
  visible: boolean;
  strong: boolean;
  score: number;
  circularity: number;
}): {quality: SignalQuality; label: string} {
  if (!input.visible) {
    return {quality: 'none', label: 'Signal: none yet'};
  }
  if (input.strong) {
    return {quality: 'strong', label: 'Signal: strong, steady compact return'};
  }
  if (input.score >= 0.7 && input.circularity >= 0.35) {
    return {quality: 'possible', label: 'Signal: possible compact return'};
  }
  return {quality: 'weak', label: 'Signal: weak — keep checking, do not rely on this'};
}

export const LENS_GUIDANCE =
  'Hold 1–2 ft away, slowly sweep side to side. Look for a small white dot that stays on the same spot as you change angle.';

export const IR_GUIDANCE =
  Platform.OS === 'ios'
    ? 'Turn off or dim the room lights. Look for small purple or white points. Many iPhone rear cameras filter infrared strongly, so try the front camera too.'
    : 'Turn off or dim the room lights. Look for small purple or white points. Many phone rear cameras filter infrared strongly, so try the front camera too.';
