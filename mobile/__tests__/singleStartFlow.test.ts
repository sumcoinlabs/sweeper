import {HOME_START_LABEL} from '../src/services/sweepFlow';

// Node globals are not typed in this React Native tsconfig, so declare the few used here.
declare const __dirname: string;
declare function require(name: string): any;
const fs = require('fs');
const path = require('path');

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('single-start home screen', () => {
  const home = read('src/screens/HomeScreen.tsx');
  const app = read('App.tsx');

  it('offers exactly one primary action, Start Sweep', () => {
    expect(HOME_START_LABEL).toBe('Start Sweep');
    expect(home.match(/<PrimaryButton/g) ?? []).toHaveLength(1);
    expect(home).toContain('title={HOME_START_LABEL}');
    expect(home).not.toMatch(/<SecondaryButton/);
  });

  it('removes the old competing entry points', () => {
    expect(home).not.toMatch(/OPEN CAMERA SCANNER/);
    expect(home).not.toMatch(/START FULL SWEEP/);
    expect(home).not.toMatch(/onCameraScan/);
    expect(app).not.toMatch(/onCameraScan/);
  });

  it('keeps tutorial replay as a small secondary link', () => {
    expect(home).toContain('How Safeteed works');
    expect(home).toContain('onReplayTutorial');
    expect(app).toContain('replayKey={tutorialReplayKey}');
  });

  it('starts the guided sweep from the single button', () => {
    expect(app).toContain('onStart={startSweep}');
    expect(app).toMatch(/const startSweep = \(\) => \{[\s\S]*?setSweepMode\('guided'\)[\s\S]*?setStep\('location'\)/);
  });
});

describe('in-sweep mode switching', () => {
  const app = read('App.tsx');

  it.each([
    'LocationScreen',
    'NetworkScreen',
    'BluetoothScreen',
    'ChecklistScreen',
    'SummaryScreen',
    'CameraAssistScreen',
  ])('shows the Guided / Quick switcher on %s', screen => {
    const block = app.slice(app.indexOf('<' + screen));
    const end = block.indexOf('/>');
    expect(block.slice(0, end)).toContain('modeSwitcher');
  });

  it('returns from Quick Camera Check to the guided step instead of home', () => {
    expect(app).toContain('quickCameraDoneTarget(guidedResumeStep)');
    expect(app).toContain("'Back to Guided Room Sweep'");
  });
});
