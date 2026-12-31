import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import {
  analyzeHarnessForAgentsMd,
  convertHarnessToAgentsMd,
  formatAgentsMdReport,
  inferNestedAgentsMd,
  touchesExistingAgentsMd,
} from '../../src/agents-md-convert';

const temps: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-agents-md-'));
  temps.push(dir);
  return dir;
}

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

afterEach(() => {
  while (temps.length) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

test('inferNestedAgentsMd resolves single-directory glob rules to nested <dir>/AGENTS.md when directory exists', () => {
  const ws = makeTempDir();
  fs.mkdirSync(path.join(ws, 'src', 'webview'), { recursive: true });

  assert.equal(inferNestedAgentsMd(ws, 'src/webview/**'), path.join(ws, 'src', 'webview', 'AGENTS.md'));
  assert.equal(inferNestedAgentsMd(ws, '**/src/webview/*.ts'), path.join(ws, 'src', 'webview', 'AGENTS.md'));
  assert.equal(inferNestedAgentsMd(ws, 'src/missing/**'), undefined);
  assert.equal(inferNestedAgentsMd(ws, 'src/**, test/**'), undefined);
});

test('convertHarnessToAgentsMd exports GEMINI.md, root rules, nested glob rules, and global skills without altering sources', () => {
  const root = makeTempDir();
  const ws = path.join(root, 'my-repo');
  const agyConfig = path.join(root, 'global-config');
  fs.mkdirSync(path.join(ws, 'src', 'webview'), { recursive: true });

  writeFile(path.join(ws, 'GEMINI.md'), '# GEMINI.md\n\nAlways run npm test before pushing.\n');
  writeFile(
    path.join(ws, '.agents', 'rules', 'coding-style.md'),
    '---\ntrigger: always_on\ndescription: Core coding conventions\n---\nUse strict TypeScript.\n',
  );
  writeFile(
    path.join(ws, '.agents', 'rules', 'webview.md'),
    '---\ntrigger: glob\nglobs: src/webview/**\ndescription: Webview rules\n---\nKeep webview zero-node.\n',
  );
  writeFile(
    path.join(agyConfig, 'skills', 'release-check', 'SKILL.md'),
    '---\nname: release-check\ndescription: Checks release readiness.\n---\n# Release Check\n',
  );

  const geminiBefore = fs.readFileSync(path.join(ws, 'GEMINI.md'), 'utf8');
  const analysis = analyzeHarnessForAgentsMd(ws, { workspaceName: 'my-repo', agyConfigDir: agyConfig, includeGlobal: true });
  assert.equal(analysis.rootAgentsMdExists, false);
  assert.equal(analysis.items.length, 4);

  const webviewRule = analysis.items.find(i => i.name === 'webview')!;
  assert.equal(webviewRule.nestedTargetPath, path.join(ws, 'src', 'webview', 'AGENTS.md'));

  const result = convertHarnessToAgentsMd(analysis, analysis.items, { existingAgentsMd: 'overwrite', emitNestedRules: true });
  assert.equal(result.failed.length, 0);
  assert.equal(result.writtenFiles.length, 3);

  // Root AGENTS.md includes GEMINI.md body, always_on rule, and exported skill index.
  const rootAgents = fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8');
  assert.match(rootAgents, /# AGENTS\.md \(my-repo\)/);
  assert.match(rootAgents, /Always run npm test before pushing\./);
  assert.match(rootAgents, /## coding-style/);
  assert.match(rootAgents, /Use strict TypeScript\./);
  assert.match(rootAgents, /`release-check`/);
  assert.doesNotMatch(rootAgents, /Keep webview zero-node/);

  // Nested rule landed in src/webview/AGENTS.md.
  const nestedAgents = fs.readFileSync(path.join(ws, 'src', 'webview', 'AGENTS.md'), 'utf8');
  assert.match(nestedAgents, /## webview/);
  assert.match(nestedAgents, /Keep webview zero-node\./);

  // Global skill exported into workspace .agents/skills/release-check/SKILL.md.
  const exportedSkill = fs.readFileSync(path.join(ws, '.agents', 'skills', 'release-check', 'SKILL.md'), 'utf8');
  assert.match(exportedSkill, /name: release-check/);

  // Original GEMINI.md is completely untouched.
  assert.equal(fs.readFileSync(path.join(ws, 'GEMINI.md'), 'utf8'), geminiBefore);

  const reportText = formatAgentsMdReport(analysis, result);
  assert.match(reportText, /3 written, 0 skipped, 0 failed/);
});

test('convertHarnessToAgentsMd honors skip and append policies when AGENTS.md already exists', () => {
  const ws = makeTempDir();
  writeFile(path.join(ws, 'GEMINI.md'), 'New instructions from GEMINI.md.\n');
  writeFile(path.join(ws, 'AGENTS.md'), '# Existing AGENTS.md\n\nKeep this section.\n');

  const analysis = analyzeHarnessForAgentsMd(ws, { workspaceName: 'demo', includeGlobal: false });
  assert.equal(analysis.rootAgentsMdExists, true);

  const skipped = convertHarnessToAgentsMd(analysis, analysis.items, { existingAgentsMd: 'skip' });
  assert.equal(skipped.writtenFiles.length, 0);
  assert.equal(skipped.skippedFiles.length, 1);
  assert.equal(fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8'), '# Existing AGENTS.md\n\nKeep this section.\n');

  const appended = convertHarnessToAgentsMd(analysis, analysis.items, { existingAgentsMd: 'append' });
  assert.equal(appended.writtenFiles.length, 1);
  const merged = fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8');
  assert.match(merged, /Keep this section\./);
  assert.match(merged, /New instructions from GEMINI\.md\./);
});

test('touchesExistingAgentsMd is true whenever the selection rewrites an existing AGENTS.md', () => {
  const root = makeTempDir();
  const ws = path.join(root, 'demo');
  const agyConfig = path.join(root, 'global-config');
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  writeFile(path.join(ws, '.agents', 'rules', 'web.md'), '---\ntrigger: glob\nglobs: src/**\n---\nWeb rules.\n');
  writeFile(path.join(agyConfig, 'skills', 'release-check', 'SKILL.md'), '---\nname: release-check\n---\n');
  const analyze = () => analyzeHarnessForAgentsMd(ws, { agyConfigDir: agyConfig, includeGlobal: true });
  const touches = (kind: string) => {
    const analysis = analyze();
    return touchesExistingAgentsMd(analysis, analysis.items.filter(i => i.kind === kind));
  };

  assert.equal(touches('skill'), false);

  writeFile(path.join(ws, 'AGENTS.md'), '# Handwritten\n');
  assert.equal(touches('skill'), true);
  assert.equal(touches('rule'), false);

  // A workspace skill adds the skill index to the root file, even when only a nested rule is selected.
  writeFile(path.join(ws, '.agents', 'skills', 'lint', 'SKILL.md'), '---\nname: lint\n---\n');
  assert.equal(touches('rule'), true);
});
