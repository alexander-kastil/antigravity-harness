import * as fs from 'fs';
import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import type { Asset, HarnessScope } from '../harness';
import type { KindProvider } from './types';

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Hooks of one scope: the hooks.json at its root, one item per handler.
 * Grouped events (PreToolUse, PostToolUse) wrap handlers in {matcher, hooks}; flat events hold handlers directly.
 */
export const hooksProvider: KindProvider = {
  kinds: ['hook'],
  scan(scope: HarnessScope): Asset[] {
    try {
      return scanHooks(scope);
    } catch {
      return [];
    }
  },
};

function scanHooks(scope: HarnessScope): Asset[] {
  const file = path.join(scope.root, 'hooks.json');
  if (!fs.existsSync(file)) return [];
  const doc: unknown = parseJsonc(fs.readFileSync(file, 'utf8'), [], { allowTrailingComma: true });
  if (!isObject(doc)) return [];
  const mtime = fs.statSync(file).mtimeMs;
  const assets: Asset[] = [];

  const add = (hookName: string, event: string, enabled: boolean, matcher: string, handler: JsonObject, jsonPath: (string | number)[]) => {
    const command = typeof handler.command === 'string' ? handler.command : '';
    assets.push({
      id: `${scope.id}|hook:${jsonPath.join('/')}`,
      scope: scope.id,
      kind: 'hook',
      name: `${hookName}: ${event}`,
      description: [matcher && `matcher ${matcher}`, command].filter(Boolean).join(', '),
      file,
      enabled,
      jsonPath,
      mtime,
    });
  };

  for (const [hookName, config] of Object.entries(doc)) {
    if (!isObject(config)) continue;
    const enabled = config.enabled !== false;
    for (const [event, entries] of Object.entries(config)) {
      if (!Array.isArray(entries)) continue;
      entries.forEach((entry: unknown, i: number) => {
        if (!isObject(entry)) return;
        if (Array.isArray(entry.hooks)) {
          const matcher = typeof entry.matcher === 'string' ? entry.matcher : '';
          entry.hooks.forEach((handler: unknown, j: number) => {
            if (isObject(handler)) add(hookName, event, enabled, matcher, handler, [hookName, event, i, 'hooks', j]);
          });
        } else {
          add(hookName, event, enabled, '', entry, [hookName, event, i]);
        }
      });
    }
  }
  return assets;
}
