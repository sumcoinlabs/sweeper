// First-run tutorial persistence and step helpers.
// Uses react-native-file-access, which is already installed and linked, so no
// new native dependency or CocoaPods change is needed.
import {Dirs, FileSystem} from 'react-native-file-access';

export const FIRST_RUN_TUTORIAL_DONE = 'done';
export const TUTORIAL_STEP_COUNT = 3;
export const FIRST_RUN_TUTORIAL_FILE = 'sweeper-first-run-tutorial.txt';

/** Show the tutorial unless the stored marker says it was completed or skipped. */
export function shouldShowFirstRunTutorial(
  stored: string | null | undefined,
): boolean {
  return (stored ?? '').trim() !== FIRST_RUN_TUTORIAL_DONE;
}

export function nextTutorialStep(step: number): number {
  if (!Number.isFinite(step)) {
    return 0;
  }
  return Math.min(
    Math.max(0, Math.floor(step)) + 1,
    TUTORIAL_STEP_COUNT - 1,
  );
}

export function isLastTutorialStep(step: number): boolean {
  return step >= TUTORIAL_STEP_COUNT - 1;
}

/**
 * Result of leaving the tutorial. Both Skip and Got it finish it for good;
 * Next only advances. Pure so Jest can cover the skip logic directly.
 */
export function tutorialAction(
  action: 'skip' | 'next' | 'gotIt',
  step: number,
): {step: number; finished: boolean} {
  if (action === 'skip' || action === 'gotIt') {
    return {step, finished: true};
  }
  if (isLastTutorialStep(step)) {
    return {step, finished: true};
  }
  return {step: nextTutorialStep(step), finished: false};
}

function markerPath(): string {
  return `${Dirs.DocumentDir}/${FIRST_RUN_TUTORIAL_FILE}`;
}

/** True when the tutorial was already completed or skipped. Never throws. */
export async function loadFirstRunTutorialSeen(): Promise<boolean> {
  try {
    const path = markerPath();
    if (!(await FileSystem.exists(path))) {
      return false;
    }
    const stored = await FileSystem.readFile(path);
    return !shouldShowFirstRunTutorial(stored);
  } catch {
    return false;
  }
}

/** Record that the tutorial was completed or skipped. Never throws. */
export async function markFirstRunTutorialSeen(): Promise<void> {
  try {
    await FileSystem.writeFile(markerPath(), FIRST_RUN_TUTORIAL_DONE);
  } catch {
    // A failed write only means the tutorial may appear again next launch.
  }
}

export const TUTORIAL_STEPS: {title: string; body: string[]}[] = [
  {
    title: 'Welcome to Safeteed',
    body: [
      'Safeteed helps you check a room for hidden cameras.',
      'Use the camera to look for lens glints and infrared light, or scan Wi-Fi and Bluetooth for devices worth a closer look.',
    ],
  },
  {
    title: 'Two camera modes',
    body: [
      'Use Lens Glint with the flash on to spot small bright reflections from a lens, or IR Check in a dark room to spot night-vision lights.',
      'Stay 2 to 6 feet from smoke detectors, clocks, outlets, and vents, tilt the phone slightly, and move it slowly.',
    ],
  },
  {
    title: 'Scan, then inspect',
    body: [
      'Tap Start Sweep to check Wi-Fi, Bluetooth, the camera, and the room in order, or switch to Quick Camera Check during the sweep for a fast look, then inspect any highlighted spot and change your angle to confirm it.',
      'Finding nothing is not an all-clear: a camera that is offline, saves to a memory card, or points away still needs a quick physical check.',
    ],
  },
];
