import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import { agyCommand } from '../../src/agy-launch';
import type { HarnessScope } from '../../src/harness';
import { settingsProvider } from '../../src/providers/settings';

// Tests run from the repo root (npm test does), so the synthetic fixtures resolve the same from out/ or a scratch build.
const FIXTURES = path.resolve(process.cwd(), 'test', 'fixtures', 'settings');
const FULL_HOME = path.join(FIXTURES, 'home');
const CONFIG_ONLY_HOME = path.join(FIXTURES, 'config-only-home');
const NO_HOME = path.join(FIXTURES, 'no-home');
const PATH_BIN = path.join(FIXTURES, 'path-bin');
const NO_BIN = path.join(FIXTURES, 'no-bin');

const saved = { home: process.env.ANTIGRAVITY_HARNESS_HOME, path: process.env.PATH };

afterEach(() => {
  if (saved.home === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
  else process.env.ANTIGRAVITY_HARNESS_HOME = saved.home;
  if (saved.path === undefined) delete process.env.PATH;
  else process.env.PATH = saved.path;
});

const globalScope = (root: string): HarnessScope => ({ id: 'global', label: 'Global', root: path.join(root, '.gemini', 'config'), readOnly: false });

test('global scope lists config.json and the agy CLI settings.json when both exist', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = FULL_HOME;
  const assets = settingsProvider.scan(globalScope(FULL_HOME));
  assert.deepEqual(
    assets.map(a => ({ id: a.id, scope: a.scope, kind: a.kind, name: a.name, file: a.file })),
    [
      { id: 'global|settings:config/config.json', scope: 'global', kind: 'settings', name: 'config/config.json', file: path.join(FULL_HOME, '.gemini', 'config', 'config.json') },
      { id: 'global|settings:antigravity-cli/settings.json', scope: 'global', kind: 'settings', name: 'antigravity-cli/settings.json', file: path.join(FULL_HOME, '.gemini', 'antigravity-cli', 'settings.json') },
    ]
  );
  assert.ok(assets.every(a => a.mtime > 0), 'each asset carries the file mtime');
});

test('global scope lists only the files that exist', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = CONFIG_ONLY_HOME;
  const assets = settingsProvider.scan(globalScope(CONFIG_ONLY_HOME));
  assert.deepEqual(assets.map(a => a.name), ['config/config.json']);
});

test('global scope with no settings files returns nothing and never throws', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = NO_HOME;
  assert.deepEqual(settingsProvider.scan(globalScope(NO_HOME)), []);
});

test('repo, built-in and plugin scopes hold no settings files in json_configs.md', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = FULL_HOME;
  const repo: HarnessScope = { id: 'repo', label: 'demo', root: path.join(FULL_HOME, 'demo', '.agents'), workspace: path.join(FULL_HOME, 'demo'), readOnly: false };
  const builtin: HarnessScope = { id: 'builtin', label: 'Built-in', root: path.join(FULL_HOME, '.gemini', 'antigravity', 'builtin'), readOnly: true };
  const plugin: HarnessScope = { id: 'plugin:demo', label: 'demo', root: path.join(FULL_HOME, '.gemini', 'config', 'plugins', 'demo'), readOnly: true };
  assert.deepEqual(settingsProvider.scan(repo), []);
  assert.deepEqual(settingsProvider.scan(builtin), []);
  assert.deepEqual(settingsProvider.scan(plugin), []);
});

test('the provider declares the settings kind only', () => {
  assert.deepEqual(settingsProvider.kinds, ['settings']);
});

test('agyCommand is agy when an agy file sits on PATH', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = FULL_HOME;
  process.env.PATH = PATH_BIN;
  assert.equal(agyCommand(), 'agy');
});

test('agyCommand falls back to ~/.gemini/bin/agy.exe on Windows and to agy elsewhere', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = FULL_HOME;
  process.env.PATH = NO_BIN;
  const expected = process.platform === 'win32' ? path.join(FULL_HOME, '.gemini', 'bin', 'agy.exe') : 'agy';
  assert.equal(agyCommand(), expected);
});
