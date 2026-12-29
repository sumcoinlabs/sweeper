import {useCallback, useEffect, useState} from 'react';
import {Dirs, FileSystem} from 'react-native-file-access';

export const CONSENT_LABEL = 'I am 16 or older';
export const CONSENT_FILE = Dirs.DocumentDir + '/safeteed-consent.json';

export interface ConsentData {
  confirmed16Plus: boolean;
  onboardingComplete?: boolean;
}

export interface OnboardingState {
  confirmed16Plus: boolean;
  complete: boolean;
  previouslyDeclined: boolean;
}

function parseConsent(raw: string): ConsentData | null {
  try {
    const data = JSON.parse(raw) as ConsentData;
    if (!data || typeof data !== 'object') {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * First launch and unreadable storage both count as not confirmed.
 * Returning users skip onboarding only after a stored 16+ confirmation.
 */
export async function loadOnboardingState(): Promise<OnboardingState> {
  try {
    const exists = await FileSystem.exists(CONSENT_FILE);
    if (!exists) {
      return {confirmed16Plus: false, complete: false, previouslyDeclined: false};
    }
    const raw = await FileSystem.readFile(CONSENT_FILE, 'utf8');
    const data = parseConsent(raw);
    const confirmed16Plus = data?.confirmed16Plus === true;
    // Older files only stored confirmed16Plus. A stored true still skips
    // onboarding; a stored false keeps the age gate in place.
    const complete = confirmed16Plus && data?.onboardingComplete !== false;
    return {
      confirmed16Plus,
      complete,
      previouslyDeclined: !confirmed16Plus,
    };
  } catch {
    return {confirmed16Plus: false, complete: false, previouslyDeclined: false};
  }
}

export async function loadConsent(): Promise<boolean> {
  const state = await loadOnboardingState();
  return state.confirmed16Plus;
}

export async function saveConsent(value: boolean): Promise<void> {
  try {
    await FileSystem.writeFile(
      CONSENT_FILE,
      JSON.stringify({
        confirmed16Plus: value,
        onboardingComplete: value,
      }),
      'utf8',
    );
  } catch {
    // Ignore write errors
  }
}

export async function saveOnboardingComplete(): Promise<void> {
  await saveConsent(true);
}

export function useConsent() {
  const [confirmed16Plus, setConfirmed16PlusState] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadOnboardingState().then(state => {
      setConfirmed16PlusState(state.confirmed16Plus);
      setReady(true);
    });
  }, []);

  const setConfirmed16Plus = useCallback((value: boolean) => {
    setConfirmed16PlusState(value);
    saveConsent(value);
  }, []);

  return {confirmed16Plus, setConfirmed16Plus, ready};
}
