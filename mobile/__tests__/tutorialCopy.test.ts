import {TUTORIAL_STEPS} from '../src/services/firstRunTutorial';

jest.mock('react-native-file-access', () => ({
  Dirs: {DocumentDir: '/mock/DocumentDir'},
  FileSystem: {
    exists: jest.fn(async () => false),
    readFile: jest.fn(async () => ''),
    writeFile: jest.fn(async () => undefined),
  },
}));

describe('first-run tutorial copy', () => {
  const text = TUTORIAL_STEPS.map(step => step.body.join(' ')).join(' ');

  it('keeps step 2 plain and free of timing jargon', () => {
    const step2 = TUTORIAL_STEPS[1].body.join(' ');
    expect(step2).not.toMatch(/reticle/i);
    expect(step2).not.toMatch(/1\.8/);
    expect(step2).toContain('Stay 2 to 6 feet');
    expect(step2).toContain('move it slowly');
    expect(step2).toContain('Lens Glint');
    expect(step2).toContain('IR Check');
    expect(TUTORIAL_STEPS[1].body.length).toBeLessThanOrEqual(2);
  });

  it('keeps the honest step 3 takeaway in two short sentences', () => {
    const step3 = TUTORIAL_STEPS[2].body.join(' ');
    expect(step3).toContain('Finding nothing is not an all-clear');
    expect(step3).toContain('memory card');
    expect(TUTORIAL_STEPS[2].body.length).toBeLessThanOrEqual(2);
    expect(text).not.toMatch(/reticle/i);
  });
});
