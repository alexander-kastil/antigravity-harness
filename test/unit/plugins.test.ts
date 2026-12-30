import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import type { Asset, HarnessScope } from '../../src/harness';
import { pluginScopes, pluginsProvider } from '../../src/providers/plugins';

// Synthetic fixtures only: the fake home and workspace under test/fixtures/plugins are read, never written.
// The test runs from the repo root, where the fixture paths resolve.
const FIXTURES = path.join(process.cwd(), 'test', 'fixtures', 'plugins');
const HOME = path.join(FIXTURES, 'home');
const WORKSPACE = path.join(FIXTURES, 'workspace');

process.env.ANTIGRAVITY_HARNESS_HOME = HOME;

const builtin: HarnessScope = { id: 'builtin', label: 'Built-in', root: path.join(HOME, '.gemini', 'antigravity', 'builtin'), readOnly: true };
const global: HarnessScope = { id: 'global', label: 'Global', root: path.join(HOME, '.gemini', 'config'), readOnly: false };
const scopeOfPlugin = (name: string): HarnessScope => ({ id: `plugin:${name}`, label: name, root: path.join(global.root, 'plugins', name), readOnly: false });

const byDir = (assets: Asset[], dirName: string): Asset | undefined => assets.find(a => a.dir && path.basename(a.dir) === dirName);

test('pluginScopes lists each plugin folder once, builtin first, with readOnly set for the builtin ones', () => {
  const scopes = pluginScopes();
  const ids = scopes.map(s => s.id);
  assert.deepEqual(new Set(ids).size, ids.length, 'no scope id appears twice');
  assert.ok(!ids.includes('plugin:notes'), 'a folder without a manifest is not a plugin');

  const swarm = scopes.find(s => s.id === 'plugin:swarm')!;
  assert.equal(swarm.label, 'swarm');
  assert.equal(swarm.root, path.join(builtin.root, 'plugins', 'swarm'));
  assert.equal(swarm.readOnly, true, 'the builtin swarm plugin is read-only');

  const teamKit = scopes.find(s => s.id === 'plugin:team-kit')!;
  assert.equal(teamKit.root, path.join(global.root, 'plugins', 'team-kit'));
  assert.equal(teamKit.readOnly, false);
});

test('pluginScopes adds the plugins of a workspace .agents folder when the workspace is passed', () => {
  const scope = pluginScopes([WORKSPACE]).find(s => s.id === 'plugin:local-helper');
  assert.ok(scope, 'the repo plugin has a scope');
  assert.equal(scope!.root, path.join(WORKSPACE, '.agents', 'plugins', 'local-helper'));
  assert.equal(scope!.readOnly, false);
  assert.equal(pluginScopes().some(s => s.id === 'plugin:local-helper'), false, 'no workspace, no repo plugin');
});

test('plugin scan of the config folder reads name, description and enabled, and skips folders without a manifest', () => {
  const assets = pluginsProvider.scan(global);
  assert.ok(assets.every(a => a.kind === 'plugin'), 'the config folder has no agents of its own');
  assert.equal(assets.some(a => a.dir?.endsWith('notes')), false);

  const teamKit = byDir(assets, 'team-kit')!;
  assert.equal(teamKit.name, 'Team Kit', 'a JSONC manifest with comments and a trailing comma parses');
  assert.equal(teamKit.description, 'Fixture reviewer agents.');
  assert.equal(teamKit.scope, 'global');
  assert.equal(teamKit.enabled, false, 'no config entry: the manifest disabled flag decides');
  assert.equal(teamKit.file, path.join(global.root, 'plugins', 'team-kit', 'plugin.json'));

  const quiet = byDir(assets, 'quiet-tools')!;
  assert.equal(quiet.name, 'quiet-tools', 'no name in the manifest: the folder name is used');
  assert.equal(quiet.enabled, false, 'the config entry wins');
});

test('plugin scan of the builtin folder reads enabled from config.json', () => {
  const [swarm] = pluginsProvider.scan(builtin);
  assert.equal(swarm.scope, 'builtin');
  assert.equal(swarm.name, 'swarm');
  assert.equal(swarm.enabled, true);
  assert.equal(swarm.description, 'Fixture builtin plugin.');
});

test('a plugin is listed in the scope its folder lives in, once, and its agents are not listed there', () => {
  const plugins = [...pluginsProvider.scan(builtin), ...pluginsProvider.scan(global)];
  assert.equal(plugins.filter(a => a.dir && path.basename(a.dir) === 'swarm').length, 2, 'the builtin and the config copy each come from their own folder');
  assert.ok(plugins.every(a => a.kind === 'plugin'));
});

test('agent scan of a plugin scope reads agents/*.md with name and description from the front matter', () => {
  const agents = pluginsProvider.scan(scopeOfPlugin('team-kit'));
  assert.ok(agents.every(a => a.kind === 'agent'), 'a plugin scope holds no plugin asset');
  const reviewer = agents.find(a => a.name === 'reviewer')!;
  assert.equal(reviewer.description, 'Reviews a diff for correctness.');
  assert.equal(reviewer.scope, 'plugin:team-kit');
  assert.equal(reviewer.file, path.join(global.root, 'plugins', 'team-kit', 'agents', 'reviewer.md'));
});

test('an agent without front matter takes its file name, and a non-markdown file is not an agent', () => {
  const agents = pluginsProvider.scan(scopeOfPlugin('team-kit'));
  const scribe = agents.find(a => a.file.endsWith('scribe.md'))!;
  assert.equal(scribe.name, 'scribe');
  assert.equal(scribe.description, '');
  assert.equal(agents.some(a => a.file.endsWith('notes.txt')), false);
  assert.equal(agents.length, 2);
});

test('agent scan of the builtin plugin and of a workspace plugin', () => {
  const [planner] = pluginsProvider.scan({ id: 'plugin:swarm', label: 'swarm', root: path.join(builtin.root, 'plugins', 'swarm'), readOnly: true });
  assert.equal(planner.name, 'planner');
  assert.equal(planner.description, 'Splits a goal into steps for the other agents.');
  assert.equal(planner.kind, 'agent');

  const [helper] = pluginsProvider.scan({ id: 'plugin:local-helper', label: 'local-helper', root: path.join(WORKSPACE, '.agents', 'plugins', 'local-helper'), readOnly: false });
  assert.equal(helper.name, 'helper');
  assert.equal(helper.description, 'Answers questions about this repo.');
});

test('a scope with no plugins or agents scans to an empty list, never throws', () => {
  const missing = { id: 'plugin:nothing-here', label: 'nothing-here', root: path.join(HOME, 'does-not-exist'), readOnly: false };
  assert.deepEqual(pluginsProvider.scan(missing), []);
  assert.deepEqual(pluginsProvider.scan({ id: 'repo', label: 'repo', root: path.join(HOME, 'does-not-exist'), readOnly: false }), []);
});

test('the duplicate scope name keeps the builtin scope, and the config copy is still listed as a plugin in the config folder', () => {
  const swarmScopes = pluginScopes().filter(s => s.id === 'plugin:swarm');
  assert.equal(swarmScopes.length, 1);
  assert.equal(swarmScopes[0].readOnly, true);
  const copy = byDir(pluginsProvider.scan(global), 'swarm')!;
  assert.equal(copy.name, 'swarm-copy');
});

test('pluginsProvider and pluginScopes discover plugins declared in plugins.json with include_only, exclude and inherits', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-plugins-json-'));
  try {
    const extRoot = path.join(tmp, 'external-plugins');
    const sharedRoot = path.join(tmp, 'shared-plugins');
    const ws = path.join(tmp, 'ws');
    const write = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content, 'utf8');
    };
    write(path.join(extRoot, 'alpha', '.antigravity-plugin', 'plugin.json'), JSON.stringify({ name: 'alpha', description: 'Alpha plugin' }));
    write(path.join(extRoot, 'beta', '.antigravity-plugin', 'plugin.json'), JSON.stringify({ name: 'beta', description: 'Beta plugin' }));
    write(path.join(sharedRoot, 'gamma', 'plugin.json'), JSON.stringify({ name: 'gamma', description: 'Gamma plugin' }));
    write(
      path.join(tmp, 'shared-plugins.json'),
      JSON.stringify({ entries: [{ path: sharedRoot.replace(/\\/g, '/') }] }),
    );
    write(
      path.join(ws, '.agents', 'plugins.json'),
      JSON.stringify({
        inherits: [{ path: path.join(tmp, 'shared-plugins.json').replace(/\\/g, '/') }],
        entries: [{ path: extRoot.replace(/\\/g, '/'), exclude: ['beta'] }],
      }),
    );

    const wsScope: HarnessScope = { id: 'repo', label: 'ws', root: path.join(ws, '.agents'), workspace: ws, readOnly: false };
    const found = pluginsProvider.scan(wsScope);
    assert.deepEqual(
      found.map(p => p.name).sort(),
      ['alpha', 'gamma'],
    );
    const scopes = pluginScopes([ws]);
    assert.ok(scopes.some(s => s.id === 'plugin:alpha'));
    assert.ok(scopes.some(s => s.id === 'plugin:gamma'));
    assert.equal(scopes.some(s => s.id === 'plugin:beta'), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
