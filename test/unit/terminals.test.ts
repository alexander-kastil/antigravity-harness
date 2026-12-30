import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import { buildAgyCommand, mentionText, nextTerminalName, resolveTerminalLocation } from '../../src/agy-launch';

const FIXTURES = path.resolve(process.cwd(), 'test', 'fixtures', 'settings');
const FULL_HOME = path.join(FIXTURES, 'home');
const PATH_BIN = path.join(FIXTURES, 'path-bin');
const NO_BIN = path.join(FIXTURES, 'no-bin');

const saved = { home: process.env.ANTIGRAVITY_HARNESS_HOME, path: process.env.PATH };

afterEach(() => {
  if (saved.home === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
  else process.env.ANTIGRAVITY_HARNESS_HOME = saved.home;
  if (saved.path === undefined) delete process.env.PATH;
  else process.env.PATH = saved.path;
});

test('resolveTerminalLocation opens beside open files in editor mode when openToSide is on', () => {
  assert.equal(resolveTerminalLocation('editor', true, true), 'beside');
  assert.equal(resolveTerminalLocation('editor', true, false), 'editor');
  assert.equal(resolveTerminalLocation('editor', false, true), 'editor');
  assert.equal(resolveTerminalLocation('editor', false, false), 'editor');
});

test('resolveTerminalLocation honors panel mode regardless of open editors', () => {
  assert.equal(resolveTerminalLocation('panel', true, true), 'panel');
  assert.equal(resolveTerminalLocation('panel', false, false), 'panel');
});

test('buildAgyCommand falls back to PATH or ~/.gemini/bin/agy.exe for empty or default command and appends args', () => {
  process.env.ANTIGRAVITY_HARNESS_HOME = FULL_HOME;
  process.env.PATH = PATH_BIN;
  assert.equal(buildAgyCommand('', ''), 'agy');
  assert.equal(buildAgyCommand('agy', '--model gemini-2.5-pro'), 'agy --model gemini-2.5-pro');
  assert.equal(buildAgyCommand('agy', '--mode auto', '--continue'), 'agy --mode auto --continue');

  process.env.PATH = NO_BIN;
  const fallback = process.platform === 'win32' ? path.join(FULL_HOME, '.gemini', 'bin', 'agy.exe') : 'agy';
  assert.equal(buildAgyCommand('agy', '--mode plan'), `${fallback} --mode plan`);
});

test('buildAgyCommand keeps a custom executable verbatim', () => {
  assert.equal(buildAgyCommand('  C:\\tools\\my-agy.cmd  ', ' --effort high '), 'C:\\tools\\my-agy.cmd --effort high');
});

test('nextTerminalName numbers collisions sequentially starting at (2)', () => {
  assert.equal(nextTerminalName('agy', []), 'agy');
  assert.equal(nextTerminalName('agy', ['Claude']), 'agy');
  assert.equal(nextTerminalName('agy', ['agy']), 'agy (2)');
  assert.equal(nextTerminalName('agy', ['agy', 'agy (2)']), 'agy (3)');
  assert.equal(nextTerminalName('agy', ['agy', 'agy (3)']), 'agy (2)');
});

test('mentionText formats each path as an @ mention, quoting paths with spaces and ending in a space', () => {
  assert.equal(mentionText(['D:\\repo\\src\\index.ts']), '@D:\\repo\\src\\index.ts ');
  assert.equal(mentionText(['D:\\my repo\\a.ts', 'D:\\repo\\b.ts']), '@"D:\\my repo\\a.ts" @D:\\repo\\b.ts ');
});
