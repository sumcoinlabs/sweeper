export type SweepMode = 'guided' | 'quick';

export type GuidedStep =
  | 'location'
  | 'network'
  | 'bluetooth'
  | 'camera'
  | 'checklist'
  | 'summary';

export const SWEEP_MODES: { id: SweepMode; label: string; hint: string }[] = [
  {
    id: 'guided',
    label: 'Guided Room Sweep',
    hint: 'Wi-Fi, Bluetooth, camera, physical check',
  },
  {
    id: 'quick',
    label: 'Quick Camera Check',
    hint: 'Lens glint and IR only',
  },
];

export const HOME_START_LABEL = 'Start Sweep';

const GUIDED_STEPS: GuidedStep[] = [
  'location',
  'network',
  'bluetooth',
  'camera',
  'checklist',
  'summary',
];

export function isGuidedStep(step: string): step is GuidedStep {
  return GUIDED_STEPS.includes(step as GuidedStep);
}

export type ModeSwitchState = {
  mode: SweepMode;
  step: string;
  guidedResumeStep: GuidedStep;
};

export function switchSweepMode(
  state: ModeSwitchState,
  next: SweepMode
): ModeSwitchState {
  if (state.mode === next) {
    return state;
  }

  if (next === 'quick') {
    let resumeStep = state.guidedResumeStep;
    if (isGuidedStep(state.step)) {
      resumeStep = state.step;
    }
    return {
      mode: 'quick',
      step: 'camera',
      guidedResumeStep: resumeStep,
    };
  }

  if (next === 'guided') {
    return {
      mode: 'guided',
      step: state.guidedResumeStep,
      guidedResumeStep: state.guidedResumeStep,
    };
  }

  return state;
}

export function quickCameraDoneTarget(guidedResumeStep: GuidedStep): GuidedStep {
  return guidedResumeStep;
}

export function modeSwitcherCaption(mode: SweepMode): string {
  if (mode === 'guided') {
    return 'Running a full guided sweep of the room.';
  }
  return 'Running a quick camera-only check.';
}
