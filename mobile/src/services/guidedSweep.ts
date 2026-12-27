// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.

export type GuidedSweepStepId = 'wifi_bluetooth' | 'physical_glint' | 'ir_dark' | 'review';

export type GuidedSweepStep = {
  id: GuidedSweepStepId;
  number: number;
  title: string;
  instruction: string;
};

export const GUIDED_SWEEP_STEPS: GuidedSweepStep[] = [
  {
    id: 'wifi_bluetooth',
    number: 1,
    title: 'Step 1: Scan this room\'s Wi-Fi & Bluetooth',
    instruction:
      'See which nearby devices announce a camera or video service. A device list is not proof, and cameras on another network will not appear.',
  },
  {
    id: 'physical_glint',
    number: 2,
    title: 'Step 2: Physical & Lens Glint sweep of high-risk spots',
    instruction:
      'Check smoke detectors, alarm clocks, USB chargers, vents, mirrors, plants and routers. Hold 1–2 ft away and slowly sweep side to side.',
  },
  {
    id: 'ir_dark',
    number: 3,
    title: 'Step 3: Lights-off IR check',
    instruction:
      'Dim or turn off the lights and look for small purple or white night-vision points. Try the front camera if the rear camera shows nothing.',
  },
  {
    id: 'review',
    number: 4,
    title: 'Honest Review Summary',
    instruction:
      'Review what was actually observed. No hits is not an all-clear.',
  },
];

export const HIGH_RISK_SPOTS = [
  'Smoke detectors',
  'Alarm clocks',
  'USB chargers',
  'Vents',
  'Mirrors',
  'Plants',
  'Routers',
] as const;

export function guidedStepForScreen(
  screen: 'network' | 'bluetooth' | 'checklist' | 'camera' | 'summary',
  cameraMode?: 'lens' | 'ir',
): GuidedSweepStep {
  if (screen === 'network' || screen === 'bluetooth') return GUIDED_SWEEP_STEPS[0];
  if (screen === 'checklist') return GUIDED_SWEEP_STEPS[1];
  if (screen === 'camera') return cameraMode === 'ir' ? GUIDED_SWEEP_STEPS[2] : GUIDED_SWEEP_STEPS[1];
  return GUIDED_SWEEP_STEPS[3];
}
