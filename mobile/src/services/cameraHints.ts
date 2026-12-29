const cameraTextHints = [
  'camera',
  'ip camera',
  'ipcam',
  'network camera',
  'nvr',
  'dvr',
  'onvif',
  'axis',
  'hikvision',
  'dahua',
  'reolink',
  'amcrest',
  'foscam',
  'eufy',
  'wyze',
  'arlo',
  'ring',
  'ezviz',
  'tapo',
  'vstarcam',
  'wansview',
  'lorex',
  'swann',
];

/** Word-boundary match so "ring" does not flag "during", "string", or "offering". */
export function includesCameraHint(text: string): boolean {
  const lower = text.toLowerCase();
  return cameraTextHints.some(hint => {
    const escaped = hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lower);
  });
}
