import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { parse as parseJsonc } from 'jsonc-parser';
import { agyBuiltinDir, agyConfigDir } from '../../src/agy-paths';
import type { HarnessScope } from '../../src/harness';
import { hooksProvider } from '../../src/providers/hooks';

// The fake home is a fixture folder; tests run from the repo root, so the path does not depend on where the test is compiled.
const FIXTURE_HOME = path.resolve(process.cwd(), 'test', 'fixtures', 'hooks', 'home');
process.env.ANTIGRAVITY_HARNESS_HOME = FIXTURE_HOME;

const globalScope = (): HarnessScope => ({ id: 'global', label: 'Global', root: agyConfigDir(), readOnly: false });
const builtinScope = (): HarnessScope => ({ id: 'builtin', label: 'Built-in', root: agyBuiltinDir(), readOnly: true });
const repoScope = (folder: string): HarnessScope => ({
  id: 'repo',
  label: path.basename(folder),
  root: path.join(FIXTURE_HOME, 'work', folder, '.agents'),
  workspace: path.join(FIXTURE_HOME, 'work', folder),
  readOnly: false,
});
const pluginScope = (name: string): HarnessScope => ({
  id: `plugin:${name}`,
  label: name,
  root: path.join(agyConfigDir(), 'plugins', name),
  readOnly: false,
});

const summary = (assets: ReturnType<typeof hooksProvider.scan>) =>
  assets.map(a => ({ name: a.name, description: a.description, enabled: a.enabled, jsonPath: a.jsonPath }));

test('provider covers the hook kind only', () => {
  assert.deepEqual(hooksProvider.kinds, ['hook']);
});

test('global hooks.json gives one item per handler, with event, matcher and command', () => {
  const assets = hooksProvider.scan(globalScope());
  assert.deepEqual(summary(assets), [
    { name: 'lint-checker: PostToolUse', description: 'matcher run_command, ./scripts/lint.sh', enabled: true, jsonPath: ['lint-checker', 'PostToolUse', 0, 'hooks', 0] },
    { name: 'safety-gate: PreToolUse', description: 'matcher run_command, ./scripts/safety-check.sh', enabled: false, jsonPath: ['safety-gate', 'PreToolUse', 0, 'hooks', 0] },
    { name: 'reminder: PreInvocation', description: './scripts/reminder.sh', enabled: true, jsonPath: ['reminder', 'PreInvocation', 0] },
  ]);
});

test('every item points at its file and carries the scope id, kind and mtime', () => {
  const file = path.join(agyConfigDir(), 'hooks.json');
  for (const a of hooksProvider.scan(globalScope())) {
    assert.equal(a.file, file);
    assert.equal(a.scope, 'global');
    assert.equal(a.kind, 'hook');
    assert.equal(a.mtime, fs.statSync(file).mtimeMs);
    assert.ok(a.id.startsWith('global|hook:'));
  }
  assert.equal(new Set(hooksProvider.scan(globalScope()).map(a => a.id)).size, 3, 'ids are unique');
});

test('jsonPath leads back to the handler it describes, comments and trailing commas included', () => {
  const doc = parseJsonc(fs.readFileSync(path.join(agyConfigDir(), 'hooks.json'), 'utf8'), [], { allowTrailingComma: true });
  for (const a of hooksProvider.scan(globalScope())) {
    const handler = a.jsonPath!.reduce<any>((node, key) => node[key], doc);
    assert.equal(a.description.endsWith(handler.command), true, `${a.name} resolves to its command`);
  }
});

test('the builtin folder hooks.json is read at its root, flat SessionStart handlers included', () => {
  const assets = hooksProvider.scan(builtinScope());
  assert.deepEqual(summary(assets), [
    { name: 'builtin-session: SessionStart', description: './session/welcome.sh', enabled: true, jsonPath: ['builtin-session', 'SessionStart', 0] },
  ]);
  assert.equal(assets[0].scope, 'builtin');
});

test('a plugin reads the hooks.json at its own root', () => {
  const assets = hooksProvider.scan(pluginScope('demo-plugin'));
  assert.deepEqual(summary(assets), [
    { name: 'plugin-stop: Stop', description: './hooks/stop-check.sh', enabled: true, jsonPath: ['plugin-stop', 'Stop', 0] },
  ]);
  assert.equal(assets[0].scope, 'plugin:demo-plugin');
});

test('a repo reads <workspace>/.agents/hooks.json and lists every handler of one group, in order', () => {
  const assets = hooksProvider.scan(repoScope('demo-repo'));
  assert.deepEqual(summary(assets), [
    { name: 'repo-format: PostToolUse', description: './scripts/format.sh', enabled: true, jsonPath: ['repo-format', 'PostToolUse', 0, 'hooks', 0] },
    { name: 'repo-format: PostToolUse', description: './scripts/notify.sh', enabled: true, jsonPath: ['repo-format', 'PostToolUse', 0, 'hooks', 1] },
  ]);
  assert.equal(assets[0].scope, 'repo');
});

test('a scope with no hooks.json has no items', () => {
  const scope: HarnessScope = { id: 'repo', label: 'none', root: path.join(FIXTURE_HOME, 'work', 'no-hooks', '.agents'), readOnly: false };
  assert.deepEqual(hooksProvider.scan(scope), []);
});

test('a hooks.json that is not an object has no items and does not throw', () => {
  const scope: HarnessScope = { id: 'repo', label: 'broken', root: path.join(FIXTURE_HOME, 'work', 'broken-repo', '.agents'), readOnly: false };
  assert.deepEqual(hooksProvider.scan(scope), []);
});
