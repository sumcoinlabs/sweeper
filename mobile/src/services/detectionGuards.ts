// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// SWEEPER_DETECTION_GUARDS_V1
// Pure, dependency-free false-positive guards for the detection paths.
// Every threshold lives in an exported config object so it is easy to tune.
//
// ACCURACY NOTE: none of these rules has been validated against real hidden
// cameras. They only make existing hits harder to trigger; they do not make a
// miss any less likely. A test set of real devices is still required.

// ---------------------------------------------------------------- Lens glint

export type GlintSample = {
  x: number;
  y: number;
  peak: number;
  area: number;
} | null;

export const GLINT_CONFIG = {
  /** Number of most recent analyses considered. */
  window: 8,
  /** Candidate must be present in at least this many of the last `window`. */
  minPresent: 6,
  /** Max relative std-dev of peak brightness (stable retro-reflection). */
  maxPeakCv: 0.25,
  /** Max relative std-dev of blob area. */
  maxAreaCv: 0.5,
  /** A jump larger than this (normalized) starts a new track. */
  maxJump: 0.105,
  /** Sliding specular: mean per-sample travel above this ... */
  slideSpeed: 0.04,
  /** ... and path straightness (net / path length) above this. */
  slideStraightness: 0.8,
};

export type GlintState = {
  stable: boolean;
  sliding: boolean;
  present: number;
  total: number;
  peakCv: number;
  areaCv: number;
};

function cv(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (!(mean > 0)) return 0;
  const variance =
    values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
  return Math.sqrt(variance) / mean;
}

export function createGlintTracker(config = GLINT_CONFIG) {
  let history: GlintSample[] = [];

  const evaluate = (): GlintState => {
    const present = history.filter((s): s is NonNullable<GlintSample> => s != null);
    const peakCv = cv(present.map(s => s.peak));
    const areaCv = cv(present.map(s => s.area));

    let path = 0;
    for (let i = 1; i < present.length; i += 1) {
      path += Math.hypot(present[i].x - present[i - 1].x, present[i].y - present[i - 1].y);
    }
    const net =
      present.length > 1
        ? Math.hypot(
            present[present.length - 1].x - present[0].x,
            present[present.length - 1].y - present[0].y,
          )
        : 0;
    const speed = present.length > 1 ? path / (present.length - 1) : 0;
    const straightness = path > 0 ? net / path : 0;
    const sliding =
      present.length >= 3 &&
      speed > config.slideSpeed &&
      straightness > config.slideStraightness;

    const stable =
      history.length >= config.window &&
      present.length >= config.minPresent &&
      peakCv <= config.maxPeakCv &&
      areaCv <= config.maxAreaCv &&
      !sliding;

    return {stable, sliding, present: present.length, total: history.length, peakCv, areaCv};
  };

  return {
    push(sample: GlintSample): GlintState {
      const last = [...history].reverse().find(s => s != null);
      if (
        sample &&
        last &&
        Math.hypot(sample.x - last.x, sample.y - last.y) > config.maxJump
      ) {
        history = [];
      }
      history.push(sample);
      if (history.length > config.window) history.shift();
      return evaluate();
    },
    reset() {
      history = [];
    },
  };
}

// ------------------------------------------------------------------ IR color

/**
 * The purple/white colour floor rises with measured scene brightness, because
 * bright scenes (windows, lamps, screens) produce more false purple/white
 * highlights. At or below `darkAmbient` the original floor is unchanged.
 * Note: rear-camera IR cut filters are a hardware limit this cannot lift.
 */
export const IR_ADAPT_CONFIG = {darkAmbient: 20, brightAmbient: 75, maxBoost: 0.15};

export function adaptiveIrColorFloor(
  baseFloor: number,
  ambient: number,
  config = IR_ADAPT_CONFIG,
): number {
  const span = Math.max(1, config.brightAmbient - config.darkAmbient);
  const t = Math.min(1, Math.max(0, (ambient - config.darkAmbient) / span));
  return baseFloor + t * config.maxBoost;
}

// ------------------------------------------------------- Multi-frame AI hits

export type AiFrameHit = {score: number; label: string} | null;

export const AI_CONFIRM_CONFIG = {frames: 3, minHits: 2, frameDelayMs: 350};

export type AiAggregate = {
  confirmed: boolean;
  hits: number;
  total: number;
  best: AiFrameHit;
};

/** N-of-M agreement: confirmed only when at least `minHits` frames hit. */
export function aggregateAiFrames(
  frames: AiFrameHit[],
  minHits = AI_CONFIRM_CONFIG.minHits,
): AiAggregate {
  const hits = frames.filter((f): f is NonNullable<AiFrameHit> => f != null);
  const best = hits.reduce<AiFrameHit>(
    (acc, f) => (!acc || f.score > acc.score ? f : acc),
    null,
  );
  return {confirmed: hits.length >= minHits, hits: hits.length, total: frames.length, best};
}

/** Rolling N-of-M over successive scans (used where scans run on a timer). */
export function createAiHitHistory(
  size = AI_CONFIRM_CONFIG.frames,
  minHits = AI_CONFIRM_CONFIG.minHits,
) {
  let frames: AiFrameHit[] = [];
  return {
    push(frame: AiFrameHit): AiAggregate {
      frames.push(frame);
      if (frames.length > size) frames.shift();
      return aggregateAiFrames(frames, minHits);
    },
    reset() {
      frames = [];
    },
  };
}

// ---------------------------------------------------------------- Bluetooth

export const BLE_CONFIDENCE_CONFIG = {
  /** Fewer sightings than this in one scan lowers the tier by one. */
  minSightings: 3,
  /** A strongest RSSI below this (dBm) lowers the tier by one. */
  faintRssi: -90,
};

type TieredAssessment = {
  evidenceLevel: 'none' | 'weak' | 'moderate' | 'strong';
  backendReview: boolean;
  evidenceCodes: string[];
};

const TIER_DOWN: Record<string, 'none' | 'weak' | 'moderate' | 'strong'> = {
  strong: 'moderate',
  moderate: 'weak',
  weak: 'weak',
  none: 'none',
};

/**
 * Confidence tiers for Bluetooth evidence. A name match alone can reach at
 * most 'moderate'; 'strong' needs a second independent signal (manufacturer
 * data or a proprietary service). Few or very faint sightings lower the tier
 * by one. Only moderate/strong stay flagged for review.
 * NOTE: iOS exposes no MAC/OUI and Android mostly randomizes MACs, so OUI
 * matching is not used here.
 */
export function applyBleConfidence<T extends TieredAssessment>(
  assessment: T,
  sightings: number,
  strongestRssi: number | null,
  config = BLE_CONFIDENCE_CONFIG,
): T {
  if (assessment.evidenceLevel === 'none' || assessment.evidenceLevel === 'weak') {
    return assessment;
  }

  let level: TieredAssessment['evidenceLevel'] = assessment.evidenceLevel;
  const codes = [...assessment.evidenceCodes];

  const corroborated =
    codes.includes('PROPRIETARY_SERVICE_UUID_PRESENT') ||
    codes.includes('MANUFACTURER_DATA_PRESENT');

  if (level === 'strong' && !corroborated) {
    level = 'moderate';
    codes.push('NAME_ONLY_NOT_CORROBORATED');
  }

  const lowConfidence =
    sightings < config.minSightings ||
    (strongestRssi != null && strongestRssi < config.faintRssi);

  if (lowConfidence) {
    level = TIER_DOWN[level];
    codes.push('LOW_CONFIDENCE_FEW_OR_FAINT_SIGHTINGS');
  }

  if (level === assessment.evidenceLevel && codes.length === assessment.evidenceCodes.length) {
    return assessment;
  }

  return {
    ...assessment,
    evidenceLevel: level,
    backendReview: level === 'moderate' || level === 'strong',
    evidenceCodes: codes,
  };
}

// ------------------------------------------------------------------- Wi-Fi

export const WIFI_REVIEW_SCORE = 20;

/**
 * A bare open port (e.g. 554 on a NAS or printer) is not enough to reach the
 * review threshold: without a protocol/HTTP fingerprint, camera Bonjour/SSDP
 * advertisement or vendor hint the score is capped just below it.
 */
export function capUncorroboratedScore(
  score: number,
  corroborated: boolean,
  reviewScore = WIFI_REVIEW_SCORE,
): number {
  return corroborated || score < reviewScore ? score : reviewScore - 1;
}
