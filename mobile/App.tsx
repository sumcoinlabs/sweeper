import React, {useState, useEffect, useRef} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {HomeScreen} from './src/screens/HomeScreen';
import {LocationScreen} from './src/screens/LocationScreen';
import {NetworkScreen} from './src/screens/NetworkScreen';
import {BluetoothScreen} from './src/screens/BluetoothScreen';
import {ChecklistScreen} from './src/screens/ChecklistScreen';
import {CameraAssistScreen} from './src/screens/CameraAssistScreen';
import {SummaryScreen} from './src/screens/SummaryScreen';
import {OnboardingScreen} from './src/screens/OnboardingScreen';
import type {SweepSession, SweepStep} from './src/types';
import {DEFAULT_CHECKLIST} from './src/utils/checklist';
import {clearEvidenceCache} from './src/services/evidenceCapture';
import {submitSweep} from './src/services/api';
import type {EvidenceDescription} from './src/components/EvidenceBatchSheet';
import {FirstRunTutorial} from './src/components/FirstRunTutorial';
import {SweepModeSwitcher} from './src/components/SweepModeSwitcher';
import {loadOnboardingState} from './src/components/ConsentGate';
import {BrandLogo} from './src/components/BrandLogo';
import {getStableDeviceId} from './src/auth/deviceId';
import {AccountSettings} from './src/screens/AccountSettings';
import {palette} from './src/components/ui';
import {
  isGuidedStep,
  quickCameraDoneTarget,
  switchSweepMode,
  type GuidedStep,
  type SweepMode,
} from './src/services/sweepFlow';

function emptySession(stableId: string): SweepSession {
  return {
    anonymousId: stableId,
    location: null,
    networkDevices: [],
    bleDevices: [],
    checklist: DEFAULT_CHECKLIST.map(item => ({...item})),
    photos: [],
    notes: '',
  };
}

function defaultEmptySession(): SweepSession {
  return emptySession('');
}

export default function App() {
  const [step, setStep] = useState<SweepStep>('home');
  const [session, setSession] = useState<SweepSession>(defaultEmptySession);
  const [cameraReturnStep, setCameraReturnStep] = useState<SweepStep>('checklist');
  // Guided Room Sweep vs Quick Camera Check, switched inside the active sweep.
  const [sweepMode, setSweepMode] = useState<SweepMode>('guided');
  const [guidedResumeStep, setGuidedResumeStep] = useState<GuidedStep>('location');
  const [tutorialReplayKey, setTutorialReplayKey] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [gateReady, setGateReady] = useState(false);
  const [onboardingComplete, setOnboardingComplete] = useState(false);
  const [startOnboardingAtAge, setStartOnboardingAtAge] = useState(false);
  const stableDeviceIdRef = useRef<string>('');

  useEffect(() => {
    getStableDeviceId().then(id => {
      stableDeviceIdRef.current = id;
      setSession(current => ({...current, anonymousId: id}));
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadOnboardingState().then(state => {
      if (cancelled) {
        return;
      }
      setOnboardingComplete(state.complete);
      // A stored "not confirmed" reopens the mandatory age screen.
      setStartOnboardingAtAge(state.previouslyDeclined);
      setGateReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The session lives in memory, so evidence left by a previous run is unused.
  useEffect(() => {
    void clearEvidenceCache().catch(() => undefined);
  }, []);

  const submitEvidenceFromCamera = async (details: EvidenceDescription) => {
    const description = [
      'Where: ' + details.spot,
      'Looked like: ' + details.look,
      'Room: ' + details.room,
      details.note.trim(),
    ]
      .filter(Boolean)
      .join(' · ');
    const notes = [session.notes, description].filter(Boolean).join('\n');
    const payload = {...session, notes};
    const result = await submitSweep(payload);
    setSession(current => ({...current, notes}));
    const kept = result.photosKeptOnDevice;
    if (payload.photos.length > 0 && kept === 0) {
      try {
        await clearEvidenceCache();
        setSession(current => ({...current, photos: []}));
      } catch {
        // Submitted; cache can be cleared with a new sweep.
      }
    }
    const photoNote =
      payload.photos.length > 0 && kept > 0
        ? ' Your photo' + (kept === 1 ? '' : 's') + ' stayed on this device.'
        : '';
    return 'Submitted to Safeteed for review.' + photoNote;
  };

  const restart = () => {
    void clearEvidenceCache().catch(() => undefined);
    setSession(emptySession(stableDeviceIdRef.current));
    setSweepMode('guided');
    setGuidedResumeStep('location');
    setCameraReturnStep('checklist');
    setStep('home');
  };

  const startSweep = () => {
    if (!onboardingComplete) {
      return;
    }
    setSweepMode('guided');
    setGuidedResumeStep('location');
    setStep('location');
  };

  const changeSweepMode = (next: SweepMode) => {
    const result = switchSweepMode(
      {mode: sweepMode, step, guidedResumeStep},
      next,
    );
    setSweepMode(result.mode);
    setGuidedResumeStep(result.guidedResumeStep);
    if (result.step !== step) {
      setStep(result.step as SweepStep);
    }
  };

  const leaveCamera = () => {
    if (sweepMode === 'quick') {
      const target = quickCameraDoneTarget(guidedResumeStep);
      setSweepMode('guided');
      setStep(target);
      return;
    }
    setStep(cameraReturnStep);
  };

  const modeSwitcher =
    step === 'home' ? null : (
      <SweepModeSwitcher mode={sweepMode} onChange={changeSweepMode} />
    );

  // Keep the guided resume point current while the user moves through guided steps.
  const goGuided = (next: GuidedStep) => {
    if (isGuidedStep(next)) {
      setGuidedResumeStep(next);
    }
    setStep(next);
  };

  if (!gateReady) {
    return (
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <View style={styles.boot} testID="onboarding-boot">
          <BrandLogo size={72} />
        </View>
      </SafeAreaProvider>
    );
  }

  if (!onboardingComplete) {
    return (
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <OnboardingScreen
          startAtAge={startOnboardingAtAge}
          onComplete={() => {
            setOnboardingComplete(true);
            setStep('home');
          }}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={step === 'camera' ? 'light-content' : 'dark-content'} />
      {step === 'home' && showSettings ? (
        <AccountSettings onBack={() => setShowSettings(false)} />
      ) : step === 'home' ? (
        <HomeScreen
          onStart={startSweep}
          onReplayTutorial={() => setTutorialReplayKey(key => key + 1)}
          onOpenSettings={() => setShowSettings(true)}
        />
      ) : null}
      {step === 'location' && (
        <LocationScreen
          initial={session.location}
          modeSwitcher={modeSwitcher}
          onBack={() => setStep('home')}
          onContinue={location => {
            setSession(current => ({...current, location}));
            goGuided('network');
          }}
        />
      )}
      {step === 'network' && (
        <NetworkScreen
          initial={session.networkDevices}
          modeSwitcher={modeSwitcher}
          onBack={() => goGuided('location')}
          onContinue={networkDevices => {
            setSession(current => ({...current, networkDevices}));
            goGuided('bluetooth');
          }}
        />
      )}
      {step === 'bluetooth' && (
        <BluetoothScreen
          initial={session.bleDevices}
          modeSwitcher={modeSwitcher}
          onBack={() => goGuided('network')}
          onContinue={bleDevices => {
            setSession(current => ({...current, bleDevices}));
            setCameraReturnStep('checklist');
            goGuided('camera');
          }}
        />
      )}
      {step === 'checklist' && (
        <ChecklistScreen
          items={session.checklist}
          modeSwitcher={modeSwitcher}
          onChange={checklist => setSession(current => ({...current, checklist}))}
          onOpenCamera={() => {
            setCameraReturnStep('checklist');
            goGuided('camera');
          }}
          onContinue={() => goGuided('summary')}
          onBack={() => goGuided('bluetooth')}
        />
      )}
      {step === 'camera' && (
        <CameraAssistScreen
          quickMode={sweepMode === 'quick'}
          doneLabel={
            sweepMode === 'quick' ? 'Back to Guided Room Sweep' : 'Next: Physical Check'
          }
          onPhoto={photo => setSession(current => ({...current, photos: [...current.photos, photo]}))}
          photos={session.photos}
          onDiscardPhotos={() => setSession(current => ({...current, photos: []}))}
          onSubmitEvidence={submitEvidenceFromCamera}
          onDone={leaveCamera}
        />
      )}
      {step === 'summary' && (
        <SummaryScreen
          session={session}
          modeSwitcher={modeSwitcher}
          onNotes={notes => setSession(current => ({...current, notes}))}
          onBack={() => goGuided('checklist')}
          onRestart={restart}
          onPhotosCleared={() => setSession(current => ({...current, photos: []}))}
        />
      )}
      <FirstRunTutorial replayKey={tutorialReplayKey} />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    backgroundColor: palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
