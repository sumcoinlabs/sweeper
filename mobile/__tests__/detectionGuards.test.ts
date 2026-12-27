// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  GLINT_CONFIG,
  adaptiveIrColorFloor,
  aggregateAiFrames,
  applyBleConfidence,
  capUncorroboratedScore,
  createAiHitHistory,
  createGlintTracker,
} from '../src/services/detectionGuards';

const sample = (x: number, y: number, peak = 250, area = 30) => ({x, y, peak, area});

describe('glint tracker', () => {
  it('needs a full window before it is stable', () => {
    const t = createGlintTracker();
    let state = t.push(sample(0.5, 0.5));
    for (let i = 0; i < GLINT_CONFIG.window - 2; i += 1) state = t.push(sample(0.5, 0.5));
    expect(state.stable).toBe(false);
  });

  it('accepts a steady, bright, persistent glint', () => {
    const t = createGlintTracker();
    let state = t.push(null);
    for (let i = 0; i < GLINT_CONFIG.window; i += 1) {
      state = t.push(sample(0.5 + (i % 2) * 0.004, 0.5, 250, 30));
    }
    expect(state.stable).toBe(true);
  });

  it('rejects flickering intensity (specular)', () => {
    const t = createGlintTracker();
    let state = t.push(null);
    for (let i = 0; i < GLINT_CONFIG.window; i += 1) {
      state = t.push(sample(0.5, 0.5, i % 2 ? 255 : 120, 30));
    }
    expect(state.stable).toBe(false);
  });

  it('rejects a spot that slides quickly in one direction', () => {
    const t = createGlintTracker();
    let state = t.push(null);
    for (let i = 0; i < GLINT_CONFIG.window; i += 1) {
      state = t.push(sample(0.2 + i * 0.05, 0.5));
    }
    expect(state.sliding).toBe(true);
    expect(state.stable).toBe(false);
  });

  it('rejects too many dropouts and resets on a large jump', () => {
    const t = createGlintTracker();
    let state = t.push(null);
    for (let i = 0; i < GLINT_CONFIG.window; i += 1) {
      state = t.push(i % 2 ? sample(0.5, 0.5) : null);
    }
    expect(state.stable).toBe(false);
    t.push(sample(0.1, 0.1));
    expect(t.push(sample(0.9, 0.9)).total).toBe(1);
  });
});

describe('adaptiveIrColorFloor', () => {
  it('keeps the base floor in the dark and raises it in bright scenes', () => {
    expect(adaptiveIrColorFloor(0.3, 10)).toBeCloseTo(0.3);
    expect(adaptiveIrColorFloor(0.3, 75)).toBeCloseTo(0.45);
    expect(adaptiveIrColorFloor(0.3, 47)).toBeGreaterThan(0.3);
    expect(adaptiveIrColorFloor(0.3, 47)).toBeLessThan(0.45);
  });
});

describe('AI multi-frame agreement', () => {
  const hit = {score: 0.9, label: 'Camera'};
  it('needs 2 of 3 frames', () => {
    expect(aggregateAiFrames([hit, null, null]).confirmed).toBe(false);
    const ok = aggregateAiFrames([hit, null, {score: 0.95, label: 'Camera'}]);
    expect(ok.confirmed).toBe(true);
    expect(ok.best?.score).toBe(0.95);
  });

  it('rolls a window across scans', () => {
    const h = createAiHitHistory();
    expect(h.push(hit).confirmed).toBe(false);
    expect(h.push(hit).confirmed).toBe(true);
    h.push(null);
    expect(h.push(null).confirmed).toBe(false);
  });
});

describe('BLE confidence tiers', () => {
  const base = (level: any, codes: string[]) => ({
    evidenceLevel: level as 'none' | 'weak' | 'moderate' | 'strong',
    backendReview: level === 'strong' || level === 'moderate',
    evidenceCodes: codes,
  });

  it('caps a name-only strong match at moderate', () => {
    const out = applyBleConfidence(base('strong', ['CAMERA_TERM_IN_ADVERTISED_NAME']), 10, -60);
    expect(out.evidenceLevel).toBe('moderate');
    expect(out.backendReview).toBe(true);
  });

  it('keeps a corroborated strong match', () => {
    const a = base('strong', ['CAMERA_TERM_IN_ADVERTISED_NAME', 'MANUFACTURER_DATA_PRESENT']);
    expect(applyBleConfidence(a, 10, -60)).toBe(a);
  });

  it('lowers the tier for single or faint sightings and drops review', () => {
    const a = base('moderate', ['CAMERA_VENDOR_NAME_MATCH']);
    const few = applyBleConfidence(a, 1, -60);
    expect(few.evidenceLevel).toBe('weak');
    expect(few.backendReview).toBe(false);
    expect(applyBleConfidence(a, 10, -95).evidenceLevel).toBe('weak');
  });

  it('leaves weak/none untouched', () => {
    const a = base('none', []);
    expect(applyBleConfidence(a, 1, -99)).toBe(a);
  });
});

describe('Wi-Fi corroboration cap', () => {
  it('caps port-only scores below the review threshold', () => {
    expect(capUncorroboratedScore(28, false)).toBe(19);
    expect(capUncorroboratedScore(28, true)).toBe(28);
    expect(capUncorroboratedScore(4, false)).toBe(4);
  });
});
