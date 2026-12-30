import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import {
  analyzeClaudeHarness,
  convertMcpServer,
  convertRuleGlobs,
  formatAnalysisSummary,
  formatImportReport,
  importClaudeItems,
  mapAgentTools,
  parseClaudeHooks,
  toSkillSlug,
} from '../../src/claude-import';
import { HarnessScope, parseMarkdown } from '../../src/harness';
import { hooksProvider } from '../../src/providers/hooks';
import { rulesProvider } from '../../src/providers/instructions-rules';
import { mcpProvider } from '../../src/providers/mcp';
import { pluginsProvider } from '../../src/providers/plugins';
import { skillsProvider } from '../../src/providers/skills';

const temps: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-claude-import-'));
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

test('toSkillSlug normalizes names to Agent Skills kebab-case spec', () => {
  assert.equal(toSkillSlug('Git_Deploy Marketplace'), 'git-deploy-marketplace');
  assert.equal(toSkillSlug('---MySkill---'), 'myskill');
  assert.equal(toSkillSlug('a'.repeat(80)).length, 64);
});

test('convertRuleGlobs prefixes relative paths and expands brace patterns', () => {
  assert.deepEqual(convertRuleGlobs(['src/**/*.{ts,tsx}', '**/media/icon.png', './docs/*.md']), [
    '**/src/**/*.ts',
    '**/src/**/*.tsx',
    '**/media/icon.png',
    '**/docs/*.md',
  ]);
});

test('mapAgentTools maps Claude tools to Antigravity tools and reports dropped ones', () => {
  assert.deepEqual(mapAgentTools(undefined), {
    tools: ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task', 'search_web'],
    dropped: [],
  });
  assert.deepEqual(mapAgentTools(['Read', 'Glob', 'Edit', 'Bash', 'Skill', 'mcp__ide__getDiagnostics']), {
    tools: ['read_file', 'edit_file', 'run_command', 'manage_task'],
    dropped: ['Skill', 'mcp__ide__getDiagnostics'],
  });
});

test('parseClaudeHooks maps supported events/matchers and flags JS modules and unsupported events', () => {
  const parsed = parseClaudeHooks(
    {
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/scripts/start.mjs'], timeout: 10 }] }],
        PreToolUse: [{ matcher: 'Bash|Edit', hooks: [{ type: 'command', command: './check.sh' }] }],
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: './ignored.sh' }] }],
      },
    },
    './',
  );
  assert.equal(parsed.entries.length, 2);
  assert.deepEqual(parsed.entries[0], { event: 'SessionStart', matcher: undefined, command: 'node ./scripts/start.mjs', timeout: 10 });
  assert.deepEqual(parsed.entries[1], { event: 'PreToolUse', matcher: 'run_command|edit_file', command: './check.sh', timeout: undefined });
  assert.deepEqual(parsed.skippedEvents, ['UserPromptSubmit']);

  const modHooks = parseClaudeHooks({ modules: ['../mods/write-gate/write-gate.mjs'] });
  assert.equal(modHooks.entries.length, 0);
  assert.deepEqual(modHooks.modules, ['../mods/write-gate/write-gate.mjs']);
});

test('convertMcpServer handles stdio, Streamable HTTP, plugin variables and skips legacy SSE', () => {
  const sse = convertMcpServer({ type: 'sse', url: 'https://example.com/sse' }, { isPlugin: false, homeDir: '/home/u' });
  assert.equal(sse.importable, false);
  assert.match(sse.notes[0], /mcp-remote/);

  const pluginStdio = convertMcpServer(
    {
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'ssh-mcp', '--host=${RASPI_HOST:-192.168.0.143}'],
      env: {
        PASSTHROUGH: '${PASSTHROUGH}',
        PASSWORD: '${RASPI_PASS:-}',
      },
    },
    { isPlugin: true, homeDir: '/home/u', pluginRoot: '/plugins/raspi' },
  );
  assert.equal(pluginStdio.importable, true);
  assert.deepEqual(pluginStdio.server, {
    command: 'npx',
    args: ['-y', 'ssh-mcp', '--host=${RASPI_HOST}'],
    env: { PASSWORD: '${RASPI_PASS}' },
    variables: [
      { name: 'RASPI_HOST', title: 'Raspi Host', description: 'Value for RASPI_HOST (default: 192.168.0.143)' },
      { name: 'RASPI_PASS', title: 'Raspi Pass', description: 'Value for RASPI_PASS' },
    ],
  });
});

test('analyzeClaudeHarness and importClaudeItems cover workspace, global and marketplace scopes end-to-end', () => {
  const root = makeTempDir();
  const fakeHome = path.join(root, 'home');
  const agyConfig = path.join(fakeHome, '.gemini', 'config');
  const wsPath = path.join(root, 'my-repo');
  const otherRepoPath = path.join(root, 'other-repo');
  const claudeDir = path.join(fakeHome, '.claude');

  // Pre-existing global MCP server to verify merge does not overwrite existing entries
  writeFile(
    path.join(agyConfig, 'mcp_config.json'),
    JSON.stringify({ mcpServers: { existing: { url: 'https://keep.example/mcp' } } }, null, 2),
  );

  // === Workspace Claude harness ===
  writeFile(path.join(wsPath, 'CLAUDE.md'), '# Repo Guide\n\nFollow the workspace rules.\n');
  writeFile(
    path.join(wsPath, '.claude', 'rules', 'ci.md'),
    '---\npaths:\n  - src/**/*.{ts,tsx}\n  - media/icon.png\n---\n\n# CI rule\nKeep builds green.\n',
  );
  writeFile(path.join(wsPath, '.claude', 'rules', 'general.md'), '# Always on\nWrite tests.\n');
  writeFile(
    path.join(wsPath, '.claude', 'skills', 'repo-skill', 'SKILL.md'),
    '---\nname: repo-skill\ndescription: Repo skill description\ndisable-model-invocation: true\n---\n\n# Repo Skill\nBody.\n',
  );
  writeFile(path.join(wsPath, '.claude', 'skills', 'repo-skill', 'references', 'note.md'), 'Ref note\n');
  writeFile(path.join(wsPath, '.claude', 'skills', '.archive', 'old', 'SKILL.md'), '---\nname: old\ndescription: ignored\n---\n');
  writeFile(
    path.join(wsPath, '.claude', 'commands', 'git', 'ship.md'),
    '---\ndescription: Ship a release\nargument-hint: "[tag]"\n---\n\nShip $ARGUMENTS carefully.\n',
  );
  writeFile(
    path.join(wsPath, '.claude', 'agents', 'research.md'),
    '---\nname: research\ndescription: Custom researcher\nmodel: sonnet\ncolor: blue\ntools:\n  - Read\n  - Bash\n---\n\nResearch the repo.\n',
  );
  writeFile(
    path.join(wsPath, '.claude', 'settings.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo check' }] }],
      },
    }),
  );
  writeFile(
    path.join(wsPath, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        'repo-docs': { type: 'http', url: 'https://docs.example/mcp' },
        'legacy-sse': { type: 'sse', url: 'https://legacy.example/sse' },
      },
    }),
  );

  // === Global Claude harness ===
  writeFile(path.join(claudeDir, 'CLAUDE.md'), '# Global rules\n\nBe concise.\n');
  writeFile(
    path.join(claudeDir, 'skills', 'grill-me', 'SKILL.md'),
    '---\nname: grill-me\ndescription: Relentless design interview\n---\n\nAsk hard questions.\n',
  );
  writeFile(path.join(claudeDir, 'skills', 'synced', 'nested', 'not-a-skill.txt'), 'ignored');
  writeFile(
    path.join(fakeHome, '.claude.json'),
    JSON.stringify({
      mcpServers: {
        existing: { url: 'https://should-not-clobber.example/mcp' },
        'ms-learn': { type: 'http', url: 'https://learn.microsoft.com/api/mcp' },
      },
    }),
  );
  writeFile(
    path.join(claudeDir, 'settings.json'),
    JSON.stringify({
      enabledPlugins: {
        'demo-kit@my-market': true,
        'mod-only@my-market': false,
      },
    }),
  );

  // === Marketplace plugins ===
  const demoPluginDir = path.join(claudeDir, 'plugins', 'cache', 'my-market', 'demo-kit', '1.2.0');
  writeFile(
    path.join(demoPluginDir, '.claude-plugin', 'plugin.json'),
    JSON.stringify({
      name: 'demo-kit',
      version: '1.2.0',
      description: 'Demo marketplace plugin',
      author: { name: 'Alex', email: 'alex@example.com' },
      repository: 'https://github.com/example/demo-kit',
    }),
  );
  writeFile(
    path.join(demoPluginDir, 'skills', 'build-check', 'SKILL.md'),
    '---\nname: build-check\ndescription: Runs build checks\n---\n\nRun npm test.\n',
  );
  writeFile(path.join(demoPluginDir, 'commands', 'quick-fix.md'), '---\ndescription: Quick fix\n---\n\nFix $ARGUMENTS.\n');
  writeFile(
    path.join(demoPluginDir, 'agents', 'reviewer.md'),
    '---\nname: reviewer\ndescription: Reviews code\ntools: [Read, Grep]\n---\n\nReview carefully.\n',
  );
  writeFile(
    path.join(demoPluginDir, '.mcp.json'),
    JSON.stringify({ mcpServers: { 'kit-mcp': { type: 'http', url: 'https://kit.example/mcp' } } }),
  );
  writeFile(
    path.join(demoPluginDir, 'hooks', 'hooks.json'),
    JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/scripts/init.mjs'] }] }],
      },
    }),
  );
  writeFile(path.join(demoPluginDir, 'scripts', 'init.mjs'), 'console.log("{}");\n');
  writeFile(path.join(demoPluginDir, 'tests', 'ignored.test.js'), 'ignored\n');

  const modPluginDir = path.join(claudeDir, 'plugins', 'cache', 'my-market', 'mod-only', '0.1.0');
  writeFile(path.join(modPluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'mod-only', version: '0.1.0' }));
  writeFile(path.join(modPluginDir, 'hooks', 'hooks.json'), JSON.stringify({ modules: ['../mods/guard.mjs'] }));

  const otherPluginDir = path.join(claudeDir, 'plugins', 'cache', 'my-market', 'other-only', '1.0.0');
  writeFile(path.join(otherPluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'other-only', version: '1.0.0' }));

  const marketDir = path.join(root, 'my-market');
  writeFile(path.join(marketDir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'my-market', plugins: [{ name: 'demo-kit' }, { name: 'mod-only' }] }));

  writeFile(
    path.join(claudeDir, 'plugins', 'known_marketplaces.json'),
    JSON.stringify({ 'my-market': { source: { source: 'directory', path: marketDir }, installLocation: marketDir } }),
  );
  writeFile(
    path.join(claudeDir, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: {
        'demo-kit@my-market': [{ scope: 'user', installPath: demoPluginDir, version: '1.2.0' }],
        'mod-only@my-market': [{ scope: 'user', installPath: modPluginDir, version: '0.1.0' }],
        'other-only@my-market': [{ scope: 'project', projectPath: otherRepoPath, installPath: otherPluginDir, version: '1.0.0' }],
      },
    }),
  );

  // === Analyze ===
  const analysis = analyzeClaudeHarness({
    homeDir: fakeHome,
    agyConfigDir: agyConfig,
    workspaces: [{ name: 'my-repo', path: wsPath }],
  });

  assert.equal(analysis.marketplaces.length, 1);
  assert.equal(analysis.marketplaces[0].installedCount, 2);
  assert.equal(analysis.marketplaces[0].availableCount, 2);

  // Legacy SSE was skipped cleanly; unrelated repo plugin was excluded; .archive and synced were ignored
  assert.equal(analysis.skipped.some(s => s.name === 'legacy-sse'), true);
  assert.equal(analysis.items.some(i => i.name === 'other-only'), false);
  assert.equal(analysis.items.some(i => i.name === 'old'), false);
  assert.equal(analysis.items.some(i => i.name === 'synced'), false);

  const existingItem = analysis.items.find(i => i.scope === 'global' && i.kind === 'mcp' && i.name === 'existing')!;
  assert.equal(existingItem.existsInAgy, true);

  const researchAgent = analysis.items.find(i => i.scope === 'workspace' && i.kind === 'agent')!;
  assert.equal(researchAgent.targetName, 'claude-research');

  const modSkipped = analysis.skipped.find(s => s.scope === 'marketplace' && s.name === 'mod-only');
  assert.ok(modSkipped, 'hook-module-only plugin is reported as skipped instead of creating an empty plugin');
  assert.match(modSkipped!.reason, /hook module/);

  // Analysis summary never throws and contains all 3 scopes
  const summary = formatAnalysisSummary(analysis);
  assert.match(summary, /Workspace \(my-repo\)/);
  assert.match(summary, /Global \(~\/\.claude\)/);
  assert.match(summary, /Marketplace \(my-market\)/);

  // === Import (overwrite: false) ===
  const report = importClaudeItems(analysis.items, { overwrite: false }, fakeHome);
  assert.equal(report.failed.length, 0);
  assert.equal(report.skipped.some(r => r.item.name === 'existing'), true);
  assert.ok(report.imported.length >= 10);
  assert.match(formatImportReport(report), /Import Result:/);

  // Verify existing global MCP server was preserved and ms-learn was merged in
  const globalScope: HarnessScope = { id: 'global', label: 'Global', root: agyConfig, readOnly: false };
  const globalMcps = mcpProvider.scan(globalScope);
  assert.deepEqual(
    globalMcps.map(m => [m.name, m.description]),
    [
      ['existing', 'https://keep.example/mcp'],
      ['ms-learn', 'https://learn.microsoft.com/api/mcp'],
    ],
  );

  // Verify workspace instructions, rules, skills, hooks are scanned cleanly by Antigravity Harness providers
  const repoScope: HarnessScope = { id: 'repo', label: 'my-repo', root: path.join(wsPath, '.agents'), workspace: wsPath, readOnly: false };
  const repoRules = rulesProvider.scan(repoScope);
  assert.ok(repoRules.some(a => a.kind === 'instructions' && a.name === 'GEMINI.md'));
  const ciRule = repoRules.find(a => a.kind === 'rule' && a.name === 'ci')!;
  assert.equal(ciRule.meta?.trigger, 'glob');
  assert.deepEqual(ciRule.meta?.globs, ['**/src/**/*.ts', '**/src/**/*.tsx', '**/media/icon.png']);
  const generalRule = repoRules.find(a => a.kind === 'rule' && a.name === 'general')!;
  assert.equal(generalRule.meta?.trigger, 'always_on');

  const repoSkills = skillsProvider.scan(repoScope);
  assert.deepEqual(
    repoSkills.map(s => s.name),
    ['git-ship', 'repo-skill'],
  );
  for (const s of repoSkills) assert.deepEqual(s.spec, [], `skill ${s.name} should have zero spec issues`);
  const shipDoc = parseMarkdown(fs.readFileSync(path.join(wsPath, '.agents', 'skills', 'git-ship', 'SKILL.md'), 'utf8'));
  assert.match(shipDoc.body, /the argument the user gave/);

  const repoHooks = hooksProvider.scan(repoScope);
  assert.equal(repoHooks.length, 1);
  assert.match(repoHooks[0].description, /matcher run_command, echo check/);

  // Verify workspace agent + MCP landed in claude-import plugin and scan cleanly
  const wsImportScope: HarnessScope = { id: 'plugin:claude-import', label: 'claude-import', root: path.join(wsPath, '.agents', 'plugins', 'claude-import'), readOnly: false };
  const wsAgents = pluginsProvider.scan(wsImportScope);
  assert.equal(wsAgents.length, 1);
  assert.equal(wsAgents[0].name, 'claude-research');
  const wsPluginMcps = mcpProvider.scan(wsImportScope);
  assert.deepEqual(wsPluginMcps.map(m => m.name), ['repo-docs']);

  // Verify marketplace plugin demo-kit landed in ~/.gemini/config/plugins/demo-kit with all parts and no email/tests
  const demoTarget = path.join(agyConfig, 'plugins', 'demo-kit');
  const demoManifest = JSON.parse(fs.readFileSync(path.join(demoTarget, 'plugin.json'), 'utf8'));
  assert.deepEqual(demoManifest.author, { name: 'Alex' });
  assert.equal(fs.existsSync(path.join(demoTarget, 'tests')), false);

  const demoScope: HarnessScope = { id: 'plugin:demo-kit', label: 'demo-kit', root: demoTarget, readOnly: false };
  assert.deepEqual(
    skillsProvider.scan(demoScope).map(s => s.name),
    ['build-check', 'quick-fix'],
  );
  for (const s of skillsProvider.scan(demoScope)) assert.deepEqual(s.spec, []);
  assert.deepEqual(
    pluginsProvider.scan(demoScope).map(a => a.name),
    ['reviewer'],
  );
  assert.deepEqual(
    mcpProvider.scan(demoScope).map(m => m.name),
    ['kit-mcp'],
  );
  assert.equal(hooksProvider.scan(demoScope).length, 1);
  assert.ok(fs.existsSync(path.join(demoTarget, 'scripts', 'init.mjs')));
});
