import {
  isGuidedStep,
  quickCameraDoneTarget,
  switchSweepMode,
  SWEEP_MODES,
  HOME_START_LABEL,
  type SweepMode,
  type GuidedStep,
} from '../src/services/sweepFlow';

describe('sweepFlow', () => {
  describe('constants', () => {
    it('HOME_START_LABEL is Start Sweep', () => {
      expect(HOME_START_LABEL).toBe('Start Sweep');
    });

    it('SWEEP_MODES has exactly the two modes with correct labels', () => {
      expect(SWEEP_MODES).toHaveLength(2);
      expect(SWEEP_MODES[0]).toEqual({
        id: 'guided',
        label: 'Guided Room Sweep',
        hint: 'Wi-Fi, Bluetooth, camera, physical check',
      });
      expect(SWEEP_MODES[1]).toEqual({
        id: 'quick',
        label: 'Quick Camera Check',
        hint: 'Lens glint and IR only',
      });
    });
  });

  describe('isGuidedStep', () => {
    it('accepts valid guided steps', () => {
      expect(isGuidedStep('location')).toBe(true);
      expect(isGuidedStep('network')).toBe(true);
      expect(isGuidedStep('bluetooth')).toBe(true);
      expect(isGuidedStep('camera')).toBe(true);
      expect(isGuidedStep('checklist')).toBe(true);
      expect(isGuidedStep('summary')).toBe(true);
    });

    it('rejects invalid steps like home', () => {
      expect(isGuidedStep('home')).toBe(false);
      expect(isGuidedStep('invalid')).toBe(false);
    });
  });

  describe('switchSweepMode', () => {
    it('switching to same mode is a no-op', () => {
      const state = {
        mode: 'guided' as SweepMode,
        step: 'location' as GuidedStep,
        guidedResumeStep: 'location' as GuidedStep,
      };
      const result = switchSweepMode(state, 'guided');
      expect(result).toBe(state);
    });

    it.each([
      'location',
      'network',
      'bluetooth',
      'camera',
      'checklist',
      'summary',
    ] as GuidedStep[])(
      'guided->quick from %s goes to camera and remembers that step',
      (step) => {
        const state = {
          mode: 'guided' as SweepMode,
          step,
          guidedResumeStep: 'location' as GuidedStep,
        };
        const result = switchSweepMode(state, 'quick');
        expect(result.mode).toBe('quick');
        expect(result.step).toBe('camera');
        expect(result.guidedResumeStep).toBe(step);
      }
    );

    it('guided->quick from non-guided step keeps previous guidedResumeStep', () => {
      const state = {
        mode: 'guided' as SweepMode,
        step: 'home',
        guidedResumeStep: 'network' as GuidedStep,
      };
      const result = switchSweepMode(state, 'quick');
      expect(result.mode).toBe('quick');
      expect(result.step).toBe('camera');
      expect(result.guidedResumeStep).toBe('network');
    });

    it('quick->guided returns to the remembered step', () => {
      const state = {
        mode: 'quick' as SweepMode,
        step: 'camera',
        guidedResumeStep: 'network' as GuidedStep,
      };
      const result = switchSweepMode(state, 'guided');
      expect(result.mode).toBe('guided');
      expect(result.step).toBe('network');
      expect(result.guidedResumeStep).toBe('network');
    });
  });

  describe('quickCameraDoneTarget', () => {
    it('returns the remembered step', () => {
      expect(quickCameraDoneTarget('network')).toBe('network');
      expect(quickCameraDoneTarget('summary')).toBe('summary');
    });
  });
});
