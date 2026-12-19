import * as fs from 'fs';
import * as path from 'path';
import { agyCliSettingsFile } from '../agy-paths';
import type { Asset, HarnessScope } from '../harness';
import type { KindProvider } from './types';

const mtimeOf = (file: string): number => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

/** The global settings files that exist: ~/.gemini/config/config.json and the agy CLI's settings.json. The repo scope defines none (json_configs.md covers skills.json and plugins.json only). */
export const settingsProvider: KindProvider = {
  kinds: ['settings'],
  scan(scope: HarnessScope): Asset[] {
    if (scope.id !== 'global') return [];
    const files: { name: string; file: string }[] = [
      { name: 'config/config.json', file: path.join(scope.root, 'config.json') },
      { name: 'antigravity-cli/settings.json', file: agyCliSettingsFile() },
    ];
    return files
      .filter(({ file }) => fs.existsSync(file))
      .map(({ name, file }) => ({ id: `${scope.id}|settings:${name}`, scope: scope.id, kind: 'settings', name, description: '', file, mtime: mtimeOf(file) }));
  },
};
