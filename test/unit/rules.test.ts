import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, after } from 'node:test';
import { rulesProvider } from '../../src/providers/instructions-rules';
import { agyConfigDir, agyBuiltinDir } from '../../src/agy-paths';
import type { HarnessScope } from '../../src/harness';

// The fixtures folder is a fake home: ANTIGRAVITY_HARNESS_HOME points at it. agy-paths reads it on each call.
const fixtureHome = [
  path.resolve(__dirname, '../../../test/fixtures/rules'),
  path.resolve(process.cwd(), 'test/fixtures/rules'),
].find(p => fs.existsSync(p))!;
process.env.ANTIGRAVITY_HARNESS_HOME = fixtureHome;

const globalScope = (): HarnessScope => ({ id: 'global', label: 'Global', root: agyConfigDir(), readOnly: false });
const repoScope = (): HarnessScope => {
  const workspace = path.join(fixtureHome, 'workspace');
  return { id: 'repo', label: 'workspace', root: path.join(workspace, '.agents'), workspace, readOnly: false };
};
const pluginScope = (): HarnessScope => ({
  id: 'plugin:demo',
  label: 'demo',
  root: path.join(agyConfigDir(), 'plugins', 'demo'),
  readOnly: false,
});
const builtinScope = (): HarnessScope => ({ id: 'builtin', label: 'Builtin', root: agyBuiltinDir(), readOnly: true });

const generated = path.join(fixtureHome, 'generated-by-test');
after(() => fs.rmSync(generated, { recursive: true, force: true }));

describe('rulesProvider.scan', () => {
  it('declares the instructions and rule kinds', () => {
    assert.deepEqual(rulesProvider.kinds, ['instructions', 'rule']);
  });

  it('reads GEMINI.md and AGENTS.md from the repo workspace and the rules under .agents/rules', () => {
    const assets = rulesProvider.scan(repoScope());
    const instructions = assets.filter(a => a.kind === 'instructions').map(a => a.name);
    assert.deepEqual(instructions, ['GEMINI.md', 'AGENTS.md']);

    const rule = assets.find(a => a.kind === 'rule')!;
    assert.equal(assets.filter(a => a.kind === 'rule').length, 1);
    assert.equal(rule.name, 'no-em-dashes');
    assert.equal(rule.scope, 'repo');
    assert.equal(rule.id, 'repo|rule:no-em-dashes');
    assert.equal(rule.description, 'No em dashes in generated text');
    assert.deepEqual(rule.meta, { trigger: 'always' });
    assert.equal(rule.file, path.join(fixtureHome, 'workspace', '.agents', 'rules', 'no-em-dashes.md'));
    assert.equal(rule.lines, 1);
  });

  it('fills rule meta from trigger, description and globs', () => {
    const rules = rulesProvider.scan(globalScope()).filter(a => a.kind === 'rule');
    const style = rules.find(a => a.name === 'style')!;
    assert.equal(style.description, 'Keep tables and headings plain');
    assert.deepEqual(style.meta, { trigger: 'always', globs: ['*.md', 'docs/**'] });
    assert.equal(style.lines, 1);
  });

  it('gives a rule without front matter an empty description and no meta', () => {
    const plain = rulesProvider.scan(globalScope()).find(a => a.name === 'plain')!;
    assert.equal(plain.description, '');
    assert.equal(plain.meta, undefined);
  });

  it('reads the global rules folder and no global instruction file', () => {
    const assets = rulesProvider.scan(globalScope());
    assert.deepEqual(assets.filter(a => a.kind === 'instructions'), []);
    assert.deepEqual(assets.filter(a => a.kind === 'rule').map(a => a.name).sort(), ['plain', 'style']);
  });

  it('reads rules/AGENTS.md as the plugin instructions and lists the other rules once', () => {
    const assets = rulesProvider.scan(pluginScope());
    const instructions = assets.filter(a => a.kind === 'instructions');
    assert.deepEqual(instructions.map(a => a.name), ['AGENTS.md']);
    assert.equal(instructions[0].description, 'Demo plugin instructions');
    assert.equal(instructions[0].scope, 'plugin:demo');

    const rules = assets.filter(a => a.kind === 'rule');
    assert.deepEqual(rules.map(a => a.name), ['extra']);
    assert.deepEqual(rules[0].meta, { trigger: 'manual', globs: ['src/**/*.ts'] });
  });

  it('returns nothing for the builtin scope, which has no rules folder', () => {
    assert.deepEqual(rulesProvider.scan(builtinScope()), []);
  });

  it('never throws for a scope whose folder does not exist', () => {
    const missing: HarnessScope = { id: 'repo', label: 'missing', root: path.join(fixtureHome, 'nowhere', '.agents'), workspace: path.join(fixtureHome, 'nowhere'), readOnly: false };
    assert.deepEqual(rulesProvider.scan(missing), []);
  });
});

describe('rulesProvider.create', () => {
  const scratchScope = (): HarnessScope => ({ id: 'repo', label: 'generated', root: generated, workspace: generated, readOnly: false });

  it('writes rules/<name>.md with the rule front matter and returns its path', () => {
    const file = rulesProvider.create!(scratchScope(), 'rule', 'new-rule');
    assert.equal(file, path.join(generated, 'rules', 'new-rule.md'));
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text, '---\ndescription: ""\ntrigger: ""\nglobs: ""\n---\n');
  });

  it('refuses to overwrite an existing rule', () => {
    assert.throws(() => rulesProvider.create!(scratchScope(), 'rule', 'new-rule'), /already exists/);
  });

  it('refuses a name the naming rule rejects', () => {
    assert.throws(() => rulesProvider.create!(scratchScope(), 'rule', 'Bad Name'));
  });

  it('refuses kinds it does not create', () => {
    assert.throws(() => rulesProvider.create!(scratchScope(), 'instructions', 'x'));
  });
});
