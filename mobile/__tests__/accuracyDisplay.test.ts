import {
  formatAccuracyDistance,
  locationLockLabel,
  usesImperialUnits,
} from '../src/services/accuracyDisplay';

describe('usesImperialUnits', () => {
  it('uses feet for US, Liberia, and Myanmar regions', () => {
    expect(usesImperialUnits('en-US')).toBe(true);
    expect(usesImperialUnits('en_US')).toBe(true);
    expect(usesImperialUnits('en-LR')).toBe(true);
    expect(usesImperialUnits('my-MM')).toBe(true);
  });

  it('uses meters for metric regions', () => {
    expect(usesImperialUnits('de-DE')).toBe(false);
    expect(usesImperialUnits('en-GB')).toBe(false);
    expect(usesImperialUnits('fr-FR')).toBe(false);
  });

  it('honors the measurement-system locale setting over region', () => {
    expect(usesImperialUnits('en-GB-u-ms-ussystem')).toBe(true);
    expect(usesImperialUnits('en-US-u-ms-metric')).toBe(false);
  });
});

describe('formatAccuracyDistance', () => {
  it('formats US readings in feet with lowercase units and no plus/minus', () => {
    expect(formatAccuracyDistance(11, 'en-US')).toBe('36 ft');
    expect(formatAccuracyDistance(11, 'en-US')).not.toMatch(/[±+]/);
  });

  it('formats metric locales in meters', () => {
    expect(formatAccuracyDistance(11, 'de-DE')).toBe('11 m');
    expect(formatAccuracyDistance(8.4, 'fr-FR')).toBe('8 m');
  });

  it('rounds feet and meters sensibly', () => {
    expect(formatAccuracyDistance(15, 'en-US')).toBe('49 ft');
    expect(formatAccuracyDistance(15.4, 'de-DE')).toBe('15 m');
    expect(formatAccuracyDistance(15.6, 'de-DE')).toBe('16 m');
  });

  it('uses miles or kilometers for large values', () => {
    expect(formatAccuracyDistance(400, 'en-US')).toBe('0.2 mi');
    expect(formatAccuracyDistance(2000, 'en-US')).toBe('1.2 mi');
    expect(formatAccuracyDistance(16000, 'en-US')).toBe('9.9 mi');
    expect(formatAccuracyDistance(16500, 'en-US')).toBe('10 mi');
    expect(formatAccuracyDistance(1500, 'de-DE')).toBe('1.5 km');
    expect(formatAccuracyDistance(12000, 'de-DE')).toBe('12 km');
  });
});

describe('locationLockLabel', () => {
  it('shows a plain locked label', () => {
    expect(locationLockLabel(11, true, 'en-US')).toBe('Location locked · 36 ft');
    expect(locationLockLabel(11, true, 'de-DE')).toBe('Location locked · 11 m');
    expect(locationLockLabel(11, true, 'en-US')).not.toContain('±');
  });
});
