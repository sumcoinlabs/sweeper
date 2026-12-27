// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// SAFETEED_SCAN_LOG_V2
// Local diagnostics only. No photos or cloud uploads.
import {Share} from 'react-native';
import {Dirs, FileSystem} from 'react-native-file-access';

const path = `${Dirs.DocumentDir}/safeteed-scan-log.txt`;
let writes = 0;
let queue: Promise<void> = Promise.resolve();
let warned = false;

function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function persist(level: string, args: unknown[]): void {
  if (!__DEV__) return;

  const entry = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message: args.map(stringify).join(' '),
  }) + '\n';

  queue = queue.then(async () => {
    if (!(await FileSystem.exists(path))) {
      await FileSystem.writeFile(path, '');
    }

    await FileSystem.appendFile(path, entry);
    writes++;

    // Prevent indefinite log growth.
    if (writes % 40 === 0) {
      const stat = await FileSystem.stat(path);

      if (stat.size > 240000) {
        const data = await FileSystem.readFile(path);
        let tail = data.slice(-140000);
        const newline = tail.indexOf('\n');

        if (newline >= 0) {
          tail = tail.slice(newline + 1);
        }

        await FileSystem.writeFile(path, tail);
      }
    }
  }).catch(error => {
    if (!warned) {
      warned = true;
      console.warn('[Safeteed][SCAN_LOG_WRITE_ERROR]', error);
    }
  });
}

export function scanInfo(...args: unknown[]): void {
  console.log(...args);
  persist('INFO', args);
}

export function scanWarn(...args: unknown[]): void {
  console.warn(...args);
  persist('WARN', args);
}

export async function shareScanLog(): Promise<void> {
  scanInfo('[Safeteed][LOG] sharing scan log');
  await queue;

  if (!(await FileSystem.exists(path))) {
    throw new Error('No scan log yet.');
  }

  const contents = await FileSystem.readFile(path);

  if (!contents.trim()) {
    throw new Error('No scan data recorded.');
  }

  try {
    await Share.share({
      title: 'Safeteed Scan Log',
      url: `file://${path}`,
    });
  } catch (error) {
    console.warn('[Safeteed][LOG] file share fallback', error);

    await Share.share({
      title: 'Safeteed Scan Log',
      message: contents.slice(-30000),
    });
  }
}
