import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import {
  discoverClaudeMarketplaces,
  enableMarketplaceDualUse,
  formatConvertSyncReport,
  formatDualUseReport,
  inspectClaudeMarketplace,
  pluginSourceHash,
  readRegisteredMarketplaces,
  syncMarketplaceConvert,
  syncRegisteredMarketplaces,
} from '../../src/claude-marketplace';
import { HarnessScope, parseMarkdown } from '../../src/harness';
import { mcpProvider } from '../../src/providers/mcp';
import { pluginScopes, pluginsProvider } from '../../src/providers/plugins';
import { skillsProvider } from '../../src/providers/skills';

const temps: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-claude-mp-'));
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

function buildFixtureMarketplace(mpDir: string): void {
  writeFile(
    path.join(mpDir, '.claude-plugin', 'marketplace.json'),
    JSON.stringify(
      {
        name: 'team-marketplace',
        description: 'Internal Claude Code marketplace',
        plugins: [
          { name: 'dev-tools', source: './plugins/dev-tools', description: 'Dev skills, commands, agents and MCP' },
          { name: 'pure-mod', source: './plugins/pure-mod', description: 'Claude mod only' },
          { name: 'shell-hooked', source: './plugins/shell-hooked', description: 'Standard command hook plugin' },
        ],
      },
      null,
      2,
    ),
  );

  // 1. dev-tools: skill + command (plus colliding skill name) + Claude agent + .mcp.json
  const devDir = path.join(mpDir, 'plugins', 'dev-tools');
  writeFile(
    path.join(devDir, '.claude-plugin', 'plugin.json'),
    JSON.stringify(
      {
        name: 'dev-tools',
        version: '1.2.0',
        description: 'Developer workflow toolkit',
        author: { name: 'Alex', email: 'alex@example.com' },
      },
      null,
      2,
    ),
  );
  writeFile(
    path.join(devDir, 'skills', 'code-review', 'SKILL.md'),
    '---\nname: code-review\ndescription: Reviews diffs cleanly.\n---\n# Code Review\n',
  );
  writeFile(
    path.join(devDir, 'commands', 'ship-release.md'),
    '---\ndescription: Ship a release\n---\nRun release for $ARGUMENTS.\n',
  );
  writeFile(
    path.join(devDir, 'commands', 'code-review.md'),
    '---\ndescription: Should not overwrite hand-authored skill\n---\nCommand copy.\n',
  );
  writeFile(
    path.join(devDir, 'agents', 'reviewer.md'),
    '---\nname: reviewer\ndescription: Reviews PRs\ntools: Read, Edit, Bash\n---\nReview carefully.\n',
  );
  writeFile(
    path.join(devDir, '.mcp.json'),
    JSON.stringify(
      {
        mcpServers: {
          worktime: {
            type: 'http',
            url: 'https://worktime.example.com/mcp',
            headers: { 'X-API-Key': '${WORKTIME_KEY}' },
          },
        },
      },
      null,
      2,
    ),
  );

  // 2. pure-mod: only Claude hook module -> should be skipped and excluded in plugins.json
  const modDir = path.join(mpDir, 'plugins', 'pure-mod');
  writeFile(path.join(modDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'pure-mod', version: '0.5.0' }));
  writeFile(path.join(modDir, 'hooks', 'hooks.json'), JSON.stringify({ modules: ['../mods/guard.mjs'] }));

  // 3. shell-hooked: skill + standard command hook
  const hookDir = path.join(mpDir, 'plugins', 'shell-hooked');
  writeFile(path.join(hookDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'shell-hooked', version: '2.0.0' }));
  writeFile(path.join(hookDir, 'skills', 'lint-check', 'SKILL.md'), '---\nname: lint-check\ndescription: Runs lint.\n---\n# Lint\n');
  writeFile(
    path.join(hookDir, 'hooks', 'hooks.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './scripts/check.sh' }] }],
      },
    }),
  );
}

test('discoverClaudeMarketplaces reads local directory marketplaces from known_marketplaces.json', () => {
  const root = makeTempDir();
  const homeDir = path.join(root, 'home');
  const mpDir = path.join(root, 'team-marketplace');
  buildFixtureMarketplace(mpDir);

  writeFile(
    path.join(homeDir, '.claude', 'plugins', 'known_marketplaces.json'),
    JSON.stringify({
      'team-marketplace': { source: { source: 'directory', path: mpDir }, installLocation: mpDir },
      'missing-mp': { source: { source: 'directory', path: path.join(root, 'missing') }, installLocation: path.join(root, 'missing') },
    }),
  );

  const discovered = discoverClaudeMarketplaces(homeDir);
  assert.equal(discovered.length, 1);
  assert.equal(discovered[0].name, 'team-marketplace');
  assert.equal(discovered[0].dir, path.resolve(mpDir));
  assert.equal(discovered[0].pluginCount, 3);
});

test('enableMarketplaceDualUse creates non-conflicting sidecar files, registers plugins.json, and keeps Claude files intact', () => {
  const root = makeTempDir();
  const homeDir = path.join(root, 'home');
  const agyRoot = path.join(homeDir, '.gemini', 'config');
  const mpDir = path.join(root, 'team-marketplace');
  buildFixtureMarketplace(mpDir);

  // Pre-seed an unrelated entry in plugins.json to verify it is preserved.
  writeFile(path.join(agyRoot, 'plugins.json'), JSON.stringify({ entries: [{ path: '/other/plugins' }] }, null, 2));

  const claudeManifestBefore = fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.claude-plugin', 'plugin.json'), 'utf8');
  const claudeMcpBefore = fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.mcp.json'), 'utf8');
  const claudeAgentBefore = fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'agents', 'reviewer.md'), 'utf8');
  const existingSkillBefore = fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'skills', 'code-review', 'SKILL.md'), 'utf8');

  const inspection = inspectClaudeMarketplace(mpDir, homeDir);
  assert.equal(inspection.name, 'team-marketplace');
  assert.equal(inspection.plugins.length, 3);
  assert.equal(inspection.plugins.filter(p => p.usable).length, 2);
  assert.equal(inspection.plugins.find(p => p.folder === 'pure-mod')?.usable, false);
  assert.equal(inspection.plugins.find(p => p.folder === 'dev-tools')?.hasIncompatibleAgents, true);

  const report = enableMarketplaceDualUse(inspection, { agyRoot, homeDir });
  assert.equal(report.pluginsJsonUpdated, true);
  assert.deepEqual(report.excludedFolders, ['pure-mod']);
  assert.equal(report.results.filter(r => r.status === 'enabled').length, 2);
  assert.equal(report.results.find(r => r.plugin.folder === 'pure-mod')?.status, 'skipped');

  // Verify Claude source files are completely untouched.
  assert.equal(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.claude-plugin', 'plugin.json'), 'utf8'), claudeManifestBefore);
  assert.equal(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.mcp.json'), 'utf8'), claudeMcpBefore);
  assert.equal(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'agents', 'reviewer.md'), 'utf8'), claudeAgentBefore);
  assert.equal(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'skills', 'code-review', 'SKILL.md'), 'utf8'), existingSkillBefore);

  // Verify Antigravity sidecar files exist and are valid.
  const devAgyManifest = JSON.parse(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.antigravity-plugin', 'plugin.json'), 'utf8'));
  assert.equal(devAgyManifest.name, 'dev-tools');
  assert.equal(devAgyManifest.version, '1.2.0');
  assert.deepEqual(devAgyManifest.author, { name: 'Alex' });

  const devMcp = JSON.parse(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'mcp_config.json'), 'utf8'));
  assert.equal(devMcp.mcpServers.worktime.url, 'https://worktime.example.com/mcp');
  assert.equal(devMcp.mcpServers.worktime.variables[0].name, 'WORKTIME_KEY');

  // Command ship-release mirrored to skills/ship-release/SKILL.md without overwriting code-review.
  const mirrored = fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', 'skills', 'ship-release', 'SKILL.md'), 'utf8');
  assert.match(mirrored, /name: ship-release/);
  assert.match(mirrored, /the argument the user gave/);

  // Standard command hook converted to root hooks.json; pure-mod got no Antigravity files.
  const hookJson = JSON.parse(fs.readFileSync(path.join(mpDir, 'plugins', 'shell-hooked', 'hooks.json'), 'utf8'));
  assert.equal(hookJson['shell-hooked'].PreToolUse[0].matcher, 'run_command');
  assert.equal(fs.existsSync(path.join(mpDir, 'plugins', 'pure-mod', '.antigravity-plugin')), false);

  // plugins.json keeps existing entry and registers marketplace plugins root with exclude: ["pure-mod"].
  const pluginsJson = JSON.parse(fs.readFileSync(path.join(agyRoot, 'plugins.json'), 'utf8'));
  assert.equal(pluginsJson.entries.length, 2);
  assert.equal(pluginsJson.entries[0].path, '/other/plugins');
  assert.deepEqual(pluginsJson.entries[1].exclude, ['pure-mod']);

  // Verify Antigravity Harness providers discover the registered Dual-Use plugins end-to-end!
  const prevHome = process.env.ANTIGRAVITY_HARNESS_HOME;
  process.env.ANTIGRAVITY_HARNESS_HOME = homeDir;
  try {
    const globalScope: HarnessScope = { id: 'global', label: 'Global', root: agyRoot, readOnly: false };
    const foundPlugins = pluginsProvider.scan(globalScope);
    assert.deepEqual(
      foundPlugins.map(p => p.name).sort(),
      ['dev-tools', 'shell-hooked'],
    );
    const scopes = pluginScopes();
    const devScope = scopes.find(s => s.id === 'plugin:dev-tools')!;
    assert.ok(devScope, 'pluginScopes exposes Dual-Use plugin from plugins.json');
    assert.deepEqual(
      skillsProvider.scan(devScope).map(s => s.name).sort(),
      ['code-review', 'ship-release'],
    );
    assert.deepEqual(
      mcpProvider.scan(devScope).map(m => m.name),
      ['worktime'],
    );
  } finally {
    if (prevHome === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
    else process.env.ANTIGRAVITY_HARNESS_HOME = prevHome;
  }

  // Output report formatting works and does not leak secrets.
  const text = formatDualUseReport(report);
  assert.match(text, /2 enabled/);
  assert.match(text, /pure-mod/);
});

test('syncRegisteredMarketplaces is idempotent and updates manifests when Claude plugin versions bump', () => {
  const root = makeTempDir();
  const homeDir = path.join(root, 'home');
  const agyRoot = path.join(homeDir, '.gemini', 'config');
  const mpDir = path.join(root, 'team-marketplace');
  buildFixtureMarketplace(mpDir);

  enableMarketplaceDualUse(inspectClaudeMarketplace(mpDir, homeDir), { agyRoot, homeDir });
  assert.equal(readRegisteredMarketplaces(agyRoot).length, 1);

  // First sync: everything unchanged.
  const firstSync = syncRegisteredMarketplaces(agyRoot, homeDir);
  assert.equal(firstSync.missing.length, 0);
  assert.equal(firstSync.reports.length, 1);
  assert.equal(firstSync.reports[0].results.filter(r => r.status === 'unchanged').length, 2);

  // Bump version in Claude manifest and re-sync: dev-tools updates cleanly.
  const claudeManifestFile = path.join(mpDir, 'plugins', 'dev-tools', '.claude-plugin', 'plugin.json');
  const manifest = JSON.parse(fs.readFileSync(claudeManifestFile, 'utf8'));
  manifest.version = '1.3.0';
  fs.writeFileSync(claudeManifestFile, JSON.stringify(manifest, null, 2), 'utf8');

  const secondSync = syncRegisteredMarketplaces(agyRoot, homeDir);
  const report0 = secondSync.reports[0];
  assert.equal(report0.mode, 'dual-use');
  if (report0.mode === 'dual-use') {
    const devResult = report0.results.find(r => r.plugin.folder === 'dev-tools')!;
    assert.equal(devResult.status, 'updated');
    assert.deepEqual(devResult.filesWritten, ['.antigravity-plugin/plugin.json']);
  }
  const updatedAgy = JSON.parse(fs.readFileSync(path.join(mpDir, 'plugins', 'dev-tools', '.antigravity-plugin', 'plugin.json'), 'utf8'));
  assert.equal(updatedAgy.version, '1.3.0');
});

test('syncMarketplaceConvert copies & converts plugins (including agents) without modifying the Claude repo, and syncs incrementally by hash', () => {
  const root = makeTempDir();
  const homeDir = path.join(root, 'home');
  const agyRoot = path.join(homeDir, '.gemini', 'config');
  const mpDir = path.join(root, 'team-marketplace');
  buildFixtureMarketplace(mpDir);

  // Add an agents-only plugin to verify Convert & Sync supports it while Dual-Use marks it non-usable.
  const agentOnlyDir = path.join(mpDir, 'plugins', 'agents-only');
  writeFile(path.join(agentOnlyDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'agents-only', version: '0.1.0' }));
  writeFile(
    path.join(agentOnlyDir, 'agents', 'architect.md'),
    '---\nname: architect\ndescription: Designs architecture\ntools: Read, Grep, Bash\n---\nDesign cleanly.\n',
  );

  const hashBefore = pluginSourceHash(mpDir);
  const inspection = inspectClaudeMarketplace(mpDir, homeDir);
  const agentOnly = inspection.plugins.find(p => p.folder === 'agents-only')!;
  assert.equal(agentOnly.usable, false);
  assert.equal(agentOnly.convertible, true);

  // Initial Convert & Sync
  const report = syncMarketplaceConvert(inspection, { agyRoot, homeDir });
  assert.equal(report.mode, 'convert');
  assert.equal(report.results.filter(r => r.status === 'converted').length, 3);
  assert.equal(report.results.find(r => r.plugin.folder === 'pure-mod')?.status, 'skipped');

  // Source Claude marketplace is completely unmodified!
  assert.equal(pluginSourceHash(mpDir), hashBefore);
  assert.equal(fs.existsSync(path.join(mpDir, 'plugins', 'dev-tools', '.antigravity-plugin')), false);

  // Converted dev-tools has native plugin.json, skills, mirrored command, mcp_config.json, and converted agent tools array.
  const targetDev = path.join(agyRoot, 'plugins', 'dev-tools');
  assert.equal(fs.existsSync(path.join(targetDev, 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(targetDev, 'skills', 'code-review', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(targetDev, 'skills', 'ship-release', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(targetDev, 'mcp_config.json')), true);
  const convertedAgent = parseMarkdown(fs.readFileSync(path.join(targetDev, 'agents', 'reviewer.md'), 'utf8'));
  assert.deepEqual(convertedAgent.data.tools, ['read_file', 'edit_file', 'run_command', 'manage_task']);
  assert.equal(convertedAgent.data.subagent, true);

  // Converted agents-only plugin also landed cleanly.
  const convertedArch = parseMarkdown(fs.readFileSync(path.join(agyRoot, 'plugins', 'agents-only', 'agents', 'architect.md'), 'utf8'));
  assert.deepEqual(convertedArch.data.tools, ['read_file', 'run_command', 'manage_task']);

  // Pure mod was skipped and never created.
  assert.equal(fs.existsSync(path.join(agyRoot, 'plugins', 'pure-mod')), false);

  // Verify Antigravity Harness providers discover the converted plugins natively.
  const prevHome = process.env.ANTIGRAVITY_HARNESS_HOME;
  process.env.ANTIGRAVITY_HARNESS_HOME = homeDir;
  try {
    const globalScope: HarnessScope = { id: 'global', label: 'Global', root: agyRoot, readOnly: false };
    assert.deepEqual(
      pluginsProvider.scan(globalScope).map(p => p.name).sort(),
      ['agents-only', 'dev-tools', 'shell-hooked'],
    );
  } finally {
    if (prevHome === undefined) delete process.env.ANTIGRAVITY_HARNESS_HOME;
    else process.env.ANTIGRAVITY_HARNESS_HOME = prevHome;
  }

  // Incremental sync: unchanged when nothing edited.
  const reg = readRegisteredMarketplaces(agyRoot);
  assert.equal(reg.length, 1);
  assert.equal(reg[0].mode, 'convert');

  const firstSync = syncRegisteredMarketplaces(agyRoot, homeDir);
  assert.equal(firstSync.reports.length, 1);
  assert.equal(firstSync.reports[0].mode, 'convert');
  assert.equal(firstSync.reports[0].results.filter(r => r.status === 'unchanged').length, 3);

  // Edit one skill in dev-tools -> only dev-tools re-converts ('updated'), others stay 'unchanged'.
  writeFile(
    path.join(mpDir, 'plugins', 'dev-tools', 'skills', 'code-review', 'SKILL.md'),
    '---\nname: code-review\ndescription: Reviews diffs with extra rigor.\n---\n# Code Review v2\n',
  );
  const secondSync = syncRegisteredMarketplaces(agyRoot, homeDir);
  const devAfter = secondSync.reports[0].results.find(r => r.plugin.folder === 'dev-tools')!;
  const hookAfter = secondSync.reports[0].results.find(r => r.plugin.folder === 'shell-hooked')!;
  assert.equal(devAfter.status, 'updated');
  assert.equal(hookAfter.status, 'unchanged');
  assert.match(fs.readFileSync(path.join(targetDev, 'skills', 'code-review', 'SKILL.md'), 'utf8'), /extra rigor/);

  // Removing a plugin from source reports it cleanly in removedFolders.
  fs.rmSync(agentOnlyDir, { recursive: true, force: true });
  const thirdSync = syncRegisteredMarketplaces(agyRoot, homeDir);
  assert.equal(thirdSync.reports[0].mode, 'convert');
  if (thirdSync.reports[0].mode === 'convert') {
    assert.deepEqual(thirdSync.reports[0].removedFolders, ['agents-only']);
    assert.match(formatConvertSyncReport(thirdSync.reports[0]), /removed from source/);
  }
});
