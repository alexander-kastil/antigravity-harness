import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { agyConfigDir } from '../../src/agy-paths';
import type { HarnessScope } from '../../src/harness';
import { mcpProvider } from '../../src/providers/mcp';

// Fixtures are read from the repository root (the test runs from there), not from the compiled folder.
const FAKE_HOME = path.resolve('test', 'fixtures', 'mcp', 'home');
const PLUGINS = path.join(FAKE_HOME, '.agents', 'plugins');

const globalScope = (): HarnessScope => ({ id: 'global', label: 'Global', root: agyConfigDir(), readOnly: false });
const pluginScope = (name: string): HarnessScope => ({ id: `plugin:${name}`, label: `plugin ${name}`, root: path.join(PLUGINS, name), readOnly: true });

let previousHome: string | undefined;

before(() => {
  assert.ok(fs.existsSync(FAKE_HOME), `fixture home missing: ${FAKE_HOME}`);
  previousHome = process.env.ANTIGRAVITY_HARNESS_HOME;
  process.env.ANTIGRAVITY_HARNESS_HOME = FAKE_HOME;
});

after(() => {
  if (previousHome === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
  else process.env.ANTIGRAVITY_HARNESS_HOME = previousHome;
});

test('the provider covers the mcp kind only', () => {
  assert.deepEqual(mcpProvider.kinds, ['mcp']);
});

test('global scope yields one asset per server, in file order, with the command or url as its description', () => {
  const assets = mcpProvider.scan(globalScope());
  assert.deepEqual(
    assets.map(a => [a.name, a.description]),
    [
      ['sqlite-helper', 'example-sqlite-server /fixture/data/example.db'],
      ['remote-service', 'https://mcp.example.test/mcp'],
      ['legacy-remote', 'https://legacy.example.test/mcp'],
    ],
  );
});

test('each asset points at its server entry in mcp_config.json', () => {
  const [first] = mcpProvider.scan(globalScope());
  assert.equal(first.kind, 'mcp');
  assert.equal(first.scope, 'global');
  assert.equal(first.id, 'global|mcp:sqlite-helper');
  assert.deepEqual(first.jsonPath, ['mcpServers', 'sqlite-helper']);
  assert.equal(first.file, path.join(agyConfigDir(), 'mcp_config.json'));
  assert.ok(first.mtime > 0, 'mtime is the file time');
});

test('the docs define no disabled flag, so no asset carries enabled', () => {
  for (const asset of mcpProvider.scan(globalScope())) assert.equal(asset.enabled, undefined);
});

test('a plugin scope reads the mcp_config.json of its own folder', () => {
  const assets = mcpProvider.scan(pluginScope('demo-kit'));
  assert.deepEqual(assets.map(a => [a.name, a.description, a.scope]), [['kit-tools', 'node tools/server.js --stdio', 'plugin:demo-kit']]);
  assert.equal(assets[0].file, path.join(PLUGINS, 'demo-kit', 'mcp_config.json'));
  assert.deepEqual(assets[0].jsonPath, ['mcpServers', 'kit-tools']);
});

test('a plugin without an mcp_config.json has no servers', () => {
  assert.deepEqual(mcpProvider.scan(pluginScope('bare-kit')), []);
});

test('a scope whose folder does not exist yields nothing and does not throw', () => {
  const missing: HarnessScope = { id: 'plugin:not-there', label: 'missing', root: path.join(PLUGINS, 'not-there'), readOnly: true };
  assert.deepEqual(mcpProvider.scan(missing), []);
});

test('repo and built-in scopes yield nothing, the docs name no file for them', () => {
  const repo: HarnessScope = { id: 'repo', label: 'repo', root: path.join(FAKE_HOME, '.agents'), workspace: FAKE_HOME, readOnly: false };
  const builtin: HarnessScope = { id: 'builtin', label: 'Built-in', root: path.join(FAKE_HOME, '.gemini', 'config'), readOnly: true };
  assert.deepEqual(mcpProvider.scan(repo), []);
  assert.deepEqual(mcpProvider.scan(builtin), []);
});
