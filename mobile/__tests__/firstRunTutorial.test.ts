jest.mock('react-native-file-access', () => {
  const files = new Map<string, string>();
  return {
    Dirs: {DocumentDir: '/mock/DocumentDir'},
    FileSystem: {
      exists: jest.fn(async (path: string) => files.has(path)),
      readFile: jest.fn(async (path: string) => {
        if (!files.has(path)) {
          throw new Error('missing');
        }
        return files.get(path);
      }),
      writeFile: jest.fn(async (path: string, data: string) => {
        files.set(path, data);
      }),
    },
    __files: files,
  };
});

import {
  FIRST_RUN_TUTORIAL_DONE,
  TUTORIAL_STEP_COUNT,
  isLastTutorialStep,
  loadFirstRunTutorialSeen,
  markFirstRunTutorialSeen,
  nextTutorialStep,
  shouldShowFirstRunTutorial,
  tutorialAction,
} from '../src/services/firstRunTutorial';

describe('first-run tutorial persistence and skip logic', () => {
  it('shows only when the stored marker is not done', () => {
    expect(shouldShowFirstRunTutorial(null)).toBe(true);
    expect(shouldShowFirstRunTutorial(undefined)).toBe(true);
    expect(shouldShowFirstRunTutorial('')).toBe(true);
    expect(shouldShowFirstRunTutorial('nope')).toBe(true);
    expect(shouldShowFirstRunTutorial(FIRST_RUN_TUTORIAL_DONE)).toBe(false);
    expect(shouldShowFirstRunTutorial('  done\n')).toBe(false);
  });

  it('advances through three steps and stops on the last', () => {
    expect(TUTORIAL_STEP_COUNT).toBe(3);
    expect(nextTutorialStep(0)).toBe(1);
    expect(nextTutorialStep(1)).toBe(2);
    expect(nextTutorialStep(2)).toBe(2);
    expect(isLastTutorialStep(1)).toBe(false);
    expect(isLastTutorialStep(2)).toBe(true);
  });

  it('skip finishes immediately from any step', () => {
    expect(tutorialAction('skip', 0)).toEqual({step: 0, finished: true});
    expect(tutorialAction('skip', 1)).toEqual({step: 1, finished: true});
    expect(tutorialAction('next', 0)).toEqual({step: 1, finished: false});
    expect(tutorialAction('next', 1)).toEqual({step: 2, finished: false});
    expect(tutorialAction('next', 2)).toEqual({step: 2, finished: true});
    expect(tutorialAction('gotIt', 2)).toEqual({step: 2, finished: true});
  });

  it('persists completion so the tutorial does not show again', async () => {
    expect(await loadFirstRunTutorialSeen()).toBe(false);
    await markFirstRunTutorialSeen();
    expect(await loadFirstRunTutorialSeen()).toBe(true);
  });
});
