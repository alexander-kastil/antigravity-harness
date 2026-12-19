import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { agyBuiltinDir, agyConfigDir, agyHomeDir } from '../../src/agy-paths';
import type { HarnessScope } from '../../src/harness';
import { skillsProvider } from '../../src/providers/skills';
import { cliLockFile, originsOf, recordOrigin } from '../../src/skill-lock';
import { specIssues } from '../../src/skill-spec';
import { addArgs, findStaged, folderHash, lastLine, stageDir } from '../../src/skills-cli';
import { catalogAddress, parseCatalog, searchCatalog } from '../../src/skills-catalog';

// The fixture is a synthetic home folder. Each test copies it into a scratch folder inside the repo's .work and points
// ANTIGRAVITY_HARNESS_HOME at the copy, so no test writes to the real home or to a temp folder.
const FIXTURE = path.join(process.cwd(), 'test', 'fixtures', 'skills');
const SCRATCH = path.join(process.cwd(), '.work', 'skills-test');
const previousHome = process.env.ANTIGRAVITY_HARNESS_HOME;
let counter = 0;
let home = '';

beforeEach(() => {
  home = path.join(SCRATCH, `home-${process.pid}-${counter++}`);
  fs.cpSync(FIXTURE, home, { recursive: true });
  process.env.ANTIGRAVITY_HARNESS_HOME = home;
});

after(() => {
  if (previousHome === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
  else process.env.ANTIGRAVITY_HARNESS_HOME = previousHome;
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const scopes = (): HarnessScope[] => [
  { id: 'global', label: 'Global', root: agyConfigDir(), readOnly: false },
  { id: 'repo', label: 'workspace', root: path.join(home, 'workspace', '.agents'), workspace: path.join(home, 'workspace'), readOnly: false },
  { id: 'builtin', label: 'Built-in', root: agyBuiltinDir(), readOnly: true },
  { id: 'plugin:demo-plugin', label: 'demo-plugin', root: path.join(home, 'plugins', 'demo-plugin'), readOnly: true },
];

const scopeNamed = (id: string) => scopes().find(s => s.id === id)!;

test('the global scope lists each skill folder with its front matter, files and spec', () => {
  const assets = skillsProvider.scan(scopeNamed('global'));
  assert.deepEqual(assets.map(a => a.name), ['other-name', 'demo-global', 'no-front']);
  const demo = assets.find(a => a.name === 'demo-global')!;
  assert.equal(demo.kind, 'skill');
  assert.equal(demo.id, 'global|skill:demo-global');
  assert.equal(demo.description, 'Synthetic global skill used by the unit tests.');
  assert.equal(demo.file, path.join(agyConfigDir(), 'skills', 'demo-global', 'SKILL.md'));
  assert.deepEqual(demo.files, ['references/notes.md', 'SKILL.md']);
  assert.ok((demo.lines ?? 0) > 0);
  assert.deepEqual(demo.spec, []);
});

test('a skill whose name differs from its folder, or has no front matter, carries the spec problems', () => {
  const assets = skillsProvider.scan(scopeNamed('global'));
  const broken = assets.find(a => a.dir?.endsWith('broken-name'))!;
  assert.ok(broken.spec?.some(m => m.includes('must match the folder "broken-name"')), JSON.stringify(broken.spec));
  const noFront = assets.find(a => a.dir?.endsWith('no-front'))!;
  assert.equal(noFront.name, 'no-front');
  assert.ok(noFront.spec?.includes('name is required'));
  assert.ok(noFront.spec?.includes('description is required'));
});

test('a loose file in a skills folder is not a skill', () => {
  const names = skillsProvider.scan(scopeNamed('global')).map(a => a.dir ?? '');
  assert.ok(!names.some(d => d.endsWith('README.txt')));
});

test('the repo, built-in and plugin scopes each read their own skills folder', () => {
  assert.deepEqual(skillsProvider.scan(scopeNamed('repo')).map(a => a.name), ['demo-repo']);
  assert.deepEqual(skillsProvider.scan(scopeNamed('builtin')).map(a => a.name), ['demo-builtin']);
  assert.deepEqual(skillsProvider.scan(scopeNamed('plugin:demo-plugin')).map(a => a.name), ['demo-plugin-skill']);
});

test('built-in and plugin skills never carry a recorded origin, the user scopes do', () => {
  const global = skillsProvider.scan(scopeNamed('global')).find(a => a.name === 'demo-global')!;
  assert.equal(global.origin?.source, 'example-owner/demo-skills');
  assert.equal(global.origin?.lock, 'global', 'the origin comes from the CLI global lock');
  assert.equal(skillsProvider.scan(scopeNamed('builtin'))[0].origin, undefined);
  assert.equal(skillsProvider.scan(scopeNamed('repo'))[0].origin, undefined);
});

test('a scope with no skills folder, or a missing root, gives no skills and does not throw', () => {
  const missing: HarnessScope = { id: 'global', label: 'Global', root: path.join(home, 'nowhere'), readOnly: false };
  assert.deepEqual(skillsProvider.scan(missing), []);
});

test('create writes SKILL.md with name and description front matter and returns its path', () => {
  const scope = scopeNamed('global');
  const file = skillsProvider.create!(scope, 'skill', 'fresh-skill');
  assert.equal(file, path.join(scope.root, 'skills', 'fresh-skill', 'SKILL.md'));
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^---\nname: fresh-skill\ndescription: /);
  const created = skillsProvider.scan(scope).find(a => a.name === 'fresh-skill')!;
  assert.deepEqual(created.spec, []);
});

test('create refuses an existing skill, an invalid name, a read-only scope and any kind but skill', () => {
  const scope = scopeNamed('global');
  assert.throws(() => skillsProvider.create!(scope, 'skill', 'demo-global'), /already exists/);
  assert.throws(() => skillsProvider.create!(scope, 'skill', 'Bad Name'));
  assert.throws(() => skillsProvider.create!(scopeNamed('builtin'), 'skill', 'fresh-skill'), /read only/);
  assert.throws(() => skillsProvider.create!(scope, 'rule', 'fresh-rule'), /creates skills/);
});

test('specIssues reports the spec breaks it knows about and nothing for a valid skill', () => {
  assert.deepEqual(specIssues('good-skill', { name: 'good-skill', description: 'Does a thing.' }), []);
  assert.ok(specIssues('Bad_Skill', { name: 'Bad_Skill', description: 'x' }).some(i => i.field === 'name'));
  assert.ok(specIssues('long', { name: 'long', description: 'x'.repeat(1025) }).some(i => i.field === 'description'));
  assert.ok(specIssues('tools', { name: 'tools', description: 'x', 'allowed-tools': 3 }).some(i => i.field === 'allowed-tools'));
});

test('a recorded origin is written beside the skills folder and read back, with no link made', () => {
  const root = agyConfigDir();
  recordOrigin(root, 'fresh-skill', { source: 'example-owner/tools', sourceType: 'github', url: 'https://github.com/example-owner/tools.git', path: 'skills/fresh-skill/SKILL.md', hash: 'abc' });
  assert.ok(fs.existsSync(path.join(root, '.skill-sources.json')));
  const origin = originsOf(root).get('fresh-skill');
  assert.equal(origin?.source, 'example-owner/tools');
  assert.equal(origin?.hash, 'abc');
  assert.ok(origin?.installedAt);
});

test('the CLI lock is read from the home folder, never from the Antigravity config folder', () => {
  assert.equal(cliLockFile(), path.join(home, '.agents', '.skill-lock.json'));
  assert.ok(agyHomeDir().startsWith(home));
});

test('folderHash matches an identical copy and changes when a file changes', () => {
  const a = path.join(home, '.gemini', 'config', 'skills', 'demo-global');
  const b = path.join(SCRATCH, `copy-${process.pid}`);
  fs.cpSync(a, b, { recursive: true });
  assert.equal(folderHash(a), folderHash(b));
  fs.appendFileSync(path.join(b, 'SKILL.md'), 'changed\n');
  assert.notEqual(folderHash(a), folderHash(b));
});

test('findStaged reads each skill once, the .agents copy first, and drops invalid names', () => {
  const stage = stageDir(path.join(home, 'workspace', '.agents'));
  assert.ok(path.basename(stage).startsWith('.skill-stage-'));
  const skill = (rel: string, name: string) => {
    fs.mkdirSync(path.join(stage, rel, name), { recursive: true });
    fs.writeFileSync(path.join(stage, rel, name, 'SKILL.md'), `---\nname: ${name}\ndescription: x\n---\n`);
  };
  skill('.claude/skills', 'alpha');
  skill('.agents/skills', 'alpha');
  skill('.agents/skills', 'beta');
  skill('.agents/skills', 'Bad Name');
  fs.writeFileSync(path.join(stage, 'skills-lock.json'), JSON.stringify({ version: 1, skills: { alpha: { source: 'example-owner/tools', skillPath: 'skills/alpha/SKILL.md' } } }));
  const found = findStaged(stage);
  assert.deepEqual(found.map(f => f.name).sort(), ['alpha', 'beta']);
  const alpha = found.find(f => f.name === 'alpha')!;
  assert.ok(alpha.dir.includes(`${path.sep}.agents${path.sep}`), alpha.dir);
  assert.equal(alpha.source, 'example-owner/tools');
  assert.equal(alpha.skillPath, 'skills/alpha/SKILL.md');
  fs.rmSync(stage, { recursive: true, force: true });
});

test('addArgs asks for a real copy with no prompts, and names one skill when given', () => {
  assert.deepEqual(addArgs('example-owner/tools'), ['add', 'example-owner/tools', '--copy', '-y']);
  assert.deepEqual(addArgs('example-owner/tools', 'alpha'), ['add', 'example-owner/tools', '--copy', '-y', '--skill', 'alpha']);
});

test('lastLine gives the last printed line, or says the CLI printed nothing', () => {
  assert.equal(lastLine('first\r\n\r\nlast line\n'), 'last line');
  assert.equal(lastLine(''), 'the skills CLI printed nothing');
});

test('parseCatalog keeps rows that name a skill and its repository, and drops the rest', () => {
  const rows = parseCatalog({
    skills: [
      { id: 'example-owner/tools/alpha', source: 'example-owner/tools', skillId: 'alpha', name: 'alpha', installs: 7, description: 'Does alpha.' },
      { id: 'example-owner/tools/beta', source: 'example-owner/tools', name: 'beta' },
      { id: 'no-source', name: 'orphan' },
      { source: 'example-owner/tools' },
    ],
  });
  assert.deepEqual(rows.map(r => r.skill), ['alpha', 'beta']);
  assert.equal(rows[0].installs, 7);
  assert.equal(rows[0].description, 'Does alpha.');
  assert.equal(rows[1].description, undefined);
  assert.equal(catalogAddress(rows[0]), 'example-owner/tools/alpha');
});

test('searchCatalog answers from a fake registry and reports a failure without throwing', async () => {
  const asked: string[] = [];
  const ok = await searchCatalog('alpha', async url => {
    asked.push(url);
    return { ok: true, status: 200, json: async () => ({ skills: [{ id: 'example-owner/tools/alpha', source: 'example-owner/tools', skillId: 'alpha', name: 'alpha' }] }) };
  });
  assert.equal(ok.skills.length, 1);
  assert.match(asked[0], /\/api\/search\?q=alpha$/);
  const refused = await searchCatalog('alpha', async () => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.equal(refused.error, 'skills.sh answered 503.');
  const down = await searchCatalog('alpha', async () => {
    throw new Error('offline');
  });
  assert.match(down.error ?? '', /Could not reach skills.sh: offline/);
  assert.deepEqual((await searchCatalog('   ')).skills, []);
});
