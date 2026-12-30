// Claude Code marketplace bridge for Google Antigravity (Dual-Use + Convert & Sync).
// Discovers local Claude marketplaces (from ~/.claude/plugins/known_marketplaces.json or any local folder) and supports:
//   1. Dual-Use: adds non-conflicting Antigravity sidecar files (.antigravity-plugin/plugin.json, mcp_config.json,
//      mirrored command skills) in place and registers the marketplace in plugins.json so Claude Code and Antigravity
//      share the exact same repo live.
//   2. Convert & Sync: copies and converts selected plugins into <agyRoot>/plugins/<name>/ (mapping Claude agent tools,
//      commands -> skills, rules, .mcp.json -> mcp_config.json, and command hooks) without modifying the Claude repo,
//      tracking source content hashes for incremental re-syncing.
// Zero vscode dependency so every operation is unit-testable directly under Node.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import { home as defaultHome } from './agy-paths';
import {
  ClaudePluginContents,
  buildAgyHookSpec,
  convertMcpServer,
  inspectPluginDir,
  listMarkdownRecursive,
  parseClaudeHooks,
  readMcpServersFromPlugin,
  sanitizeAuthor,
  sanitizeHttpsUrl,
  summarizePluginContents,
  toAssetName,
  toSkillSlug,
  writePluginFromClaude,
  writeSkillFromCommand,
} from './claude-import';
import { parseMarkdown, readText } from './harness';

export const MARKETPLACES_REGISTRY_FILE = '.claude-marketplaces.json';

export type MarketplaceMode = 'dual-use' | 'convert';

export interface DiscoveredMarketplace {
  name: string;
  dir: string;
  source: 'claude' | 'custom';
  manifestPath?: string;
  pluginCount: number;
}

export interface MarketplacePluginInfo {
  folder: string;
  name: string;
  targetName: string;
  dir: string;
  version?: string;
  description: string;
  contents: ClaudePluginContents;
  /** Usable in Dual-Use mode (has skills, commands, rules, MCP servers, or standard command hooks). */
  usable: boolean;
  /** Usable in Convert & Sync mode (includes plugins with agents whose tools are converted). */
  convertible: boolean;
  hasAntigravityManifest: boolean;
  hasMcpConfig: boolean;
  hasIncompatibleAgents: boolean;
  notes: string[];
  skipReason?: string;
  convertSkipReason?: string;
}

export interface MarketplaceInspection {
  name: string;
  dir: string;
  pluginsRoot: string;
  manifestPath?: string;
  description: string;
  plugins: MarketplacePluginInfo[];
}

export interface DualUseOptions {
  /** Antigravity root receiving plugins.json and .claude-marketplaces.json (e.g. ~/.gemini/config or <ws>/.agents). */
  agyRoot: string;
  /** Optional subset of plugin folder names to enable. Defaults to all usable plugins. */
  selectedFolders?: string[];
  /** Mirror Claude commands/*.md into skills/<slug>/SKILL.md when that skill does not already exist (default true). */
  mirrorCommands?: boolean;
  /** Home directory override for tests. */
  homeDir?: string;
}

export interface DualUsePluginResult {
  plugin: MarketplacePluginInfo;
  status: 'enabled' | 'updated' | 'unchanged' | 'skipped' | 'failed';
  filesWritten: string[];
  notes: string[];
  reason?: string;
}

export interface DualUseReport {
  mode: 'dual-use';
  marketplaceName: string;
  marketplaceDir: string;
  pluginsRoot: string;
  pluginsJsonPath: string;
  registryPath: string;
  results: DualUsePluginResult[];
  excludedFolders: string[];
  pluginsJsonUpdated: boolean;
}

export interface ConvertSyncOptions {
  /** Antigravity root whose plugins/ subfolder receives converted plugins (e.g. ~/.gemini/config or <ws>/.agents). */
  agyRoot: string;
  /** Optional workspace path for resolving ${workspaceFolder} tokens in MCP servers. */
  workspacePath?: string;
  /** Optional subset of plugin folder names to convert. Defaults to all convertible plugins. */
  selectedFolders?: string[];
  /** Re-convert even when source folder hash matches the recorded state (default false). */
  force?: boolean;
  /** Home directory override for tests. */
  homeDir?: string;
}

export interface ConvertSyncPluginResult {
  plugin: MarketplacePluginInfo;
  status: 'converted' | 'updated' | 'unchanged' | 'skipped' | 'failed';
  targetDir: string;
  notes: string[];
  reason?: string;
}

export interface ConvertSyncReport {
  mode: 'convert';
  marketplaceName: string;
  marketplaceDir: string;
  pluginsRoot: string;
  targetPluginsRoot: string;
  registryPath: string;
  results: ConvertSyncPluginResult[];
  removedFolders: string[];
}

export type MarketplaceSyncReport = DualUseReport | ConvertSyncReport;

export interface ConvertedPluginState {
  targetName: string;
  version?: string;
  hash: string;
}

export interface RegisteredMarketplace {
  name: string;
  dir: string;
  pluginsRoot: string;
  mode: MarketplaceMode;
  selectedFolders: string[];
  mirrorCommands: boolean;
  pluginStates?: Record<string, ConvertedPluginState>;
  updatedAt: string;
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const oneLine = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

const toPosix = (p: string): string => path.resolve(p).replace(/\\/g, '/');

const normalizeKey = (p: string): string => {
  const resolved = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

function readJsonc(file: string): JsonObject {
  if (!isFile(file)) return {};
  try {
    const parsed = parseJsonc(readText(file), [], { allowTrailingComma: true });
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeIfChanged(file: string, content: string): boolean {
  if (isFile(file)) {
    try {
      if (fs.readFileSync(file, 'utf8') === content) return false;
    } catch {
      // Fall through and rewrite.
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return true;
}

function hasStringToolsAgents(pluginDir: string): boolean {
  const agentsDir = path.join(pluginDir, 'agents');
  for (const rel of listMarkdownRecursive(agentsDir)) {
    try {
      const doc = parseMarkdown(readText(path.join(agentsDir, rel)));
      if (typeof doc.data.tools === 'string' && doc.data.tools.trim()) return true;
    } catch {
      // Ignore unreadable agent files.
    }
  }
  return false;
}

/** Resolves the folder containing plugin subdirectories for a Claude marketplace root. */
function detectPluginsRoot(marketplaceDir: string, manifest: JsonObject): { pluginsRoot: string; pluginEntries: { folder: string; dir: string; description?: string }[] } {
  const root = path.resolve(marketplaceDir);
  const byDir = new Map<string, { folder: string; dir: string; description?: string }>();

  if (Array.isArray(manifest.plugins)) {
    for (const raw of manifest.plugins) {
      if (!isObject(raw)) continue;
      const source = oneLine(raw.source);
      if (!source || /^https?:\/\//i.test(source)) continue;
      const resolved = path.resolve(root, source);
      if (!isDir(resolved)) continue;
      byDir.set(normalizeKey(resolved), {
        folder: path.basename(resolved),
        dir: resolved,
        description: oneLine(raw.description) || undefined,
      });
    }
  }

  const candidatePluginsDir = path.join(root, 'plugins');
  if (isDir(candidatePluginsDir)) {
    for (const entry of fs.readdirSync(candidatePluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = path.join(candidatePluginsDir, entry.name);
      const hasManifest =
        isFile(path.join(dir, '.claude-plugin', 'plugin.json')) ||
        isFile(path.join(dir, '.antigravity-plugin', 'plugin.json')) ||
        isFile(path.join(dir, 'plugin.json'));
      if (!hasManifest) continue;
      const key = normalizeKey(dir);
      if (!byDir.has(key)) byDir.set(key, { folder: entry.name, dir });
    }
  }

  const entries = [...byDir.values()].sort((a, b) => a.folder.localeCompare(b.folder));
  // Infer common parent directory if all plugins live under one folder (standard: <marketplace>/plugins).
  let pluginsRoot = isDir(candidatePluginsDir) ? candidatePluginsDir : root;
  if (entries.length) {
    const parents = new Set(entries.map(e => normalizeKey(path.dirname(e.dir))));
    if (parents.size === 1) pluginsRoot = path.dirname(entries[0].dir);
  }
  return { pluginsRoot, pluginEntries: entries };
}

/** Discovers local Claude Code marketplaces from ~/.claude/plugins/known_marketplaces.json. */
export function discoverClaudeMarketplaces(homeDir = defaultHome()): DiscoveredMarketplace[] {
  const knownFile = path.join(homeDir, '.claude', 'plugins', 'known_marketplaces.json');
  const doc = readJsonc(knownFile);
  const out: DiscoveredMarketplace[] = [];
  const seen = new Set<string>();

  for (const [name, raw] of Object.entries(doc)) {
    if (!isObject(raw)) continue;
    const installLocation = oneLine(raw.installLocation);
    const sourcePath = isObject(raw.source) ? oneLine(raw.source.path) : '';
    const dir = [installLocation, sourcePath].find(p => p && isDir(p));
    if (!dir) continue;
    const key = normalizeKey(dir);
    if (seen.has(key)) continue;
    seen.add(key);

    const manifestPath = [path.join(dir, '.claude-plugin', 'marketplace.json'), path.join(dir, 'marketplace.json')].find(isFile);
    const manifest = manifestPath ? readJsonc(manifestPath) : {};
    const { pluginEntries } = detectPluginsRoot(dir, manifest);
    if (!manifestPath && !pluginEntries.length) continue;

    out.push({
      name: oneLine(manifest.name) || name,
      dir: path.resolve(dir),
      source: 'claude',
      manifestPath,
      pluginCount: pluginEntries.length,
    });
  }

  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Inspects a local Claude marketplace directory and reports Dual-Use compatibility per plugin. */
export function inspectClaudeMarketplace(marketplaceDir: string, homeDir = defaultHome()): MarketplaceInspection {
  const root = path.resolve(marketplaceDir);
  if (!isDir(root)) throw new Error(`Marketplace folder does not exist: ${root}`);

  const manifestPath = [path.join(root, '.claude-plugin', 'marketplace.json'), path.join(root, 'marketplace.json')].find(isFile);
  const manifest = manifestPath ? readJsonc(manifestPath) : {};
  const { pluginsRoot, pluginEntries } = detectPluginsRoot(root, manifest);

  const plugins: MarketplacePluginInfo[] = pluginEntries.map(entry => {
    const inspected = inspectPluginDir(entry.dir, entry.dir, homeDir);
    const c = inspected.contents;
    const notes = [...inspected.notes];
    const hasIncompatibleAgents = hasStringToolsAgents(entry.dir);
    if (hasIncompatibleAgents) {
      notes.push('Claude agents/*.md left untouched (string tools: frontmatter is skipped by Antigravity in Dual-Use mode).');
    }

    const usable = c.skills.length > 0 || c.commands.length > 0 || c.rules.length > 0 || c.mcpServers.length > 0 || c.hooksCount > 0;
    const convertible = usable || c.agents.length > 0;
    let skipReason: string | undefined;
    if (!usable) {
      skipReason = c.hookModules.length
        ? `Mod-only plugin (${c.hookModules.length} Claude hook module${c.hookModules.length === 1 ? '' : 's'}; not supported by Antigravity).`
        : c.agents.length
          ? 'Only contains Claude agents (requires Convert & Sync mode to map Claude agent tools).'
          : 'Plugin has no Antigravity-compatible skills, commands, rules, MCP servers, or command hooks.';
    }
    let convertSkipReason: string | undefined;
    if (!convertible) {
      convertSkipReason = c.hookModules.length
        ? `Mod-only plugin (${c.hookModules.length} Claude hook module${c.hookModules.length === 1 ? '' : 's'}; not supported by Antigravity).`
        : 'Plugin has no Antigravity-compatible skills, commands, agents, rules, MCP servers, or command hooks.';
    }

    const rawName = oneLine(inspected.manifest.name) || entry.folder;
    const targetName = toAssetName(entry.folder);
    const description = oneLine(inspected.manifest.description) || entry.description || summarizePluginContents(c);

    return {
      folder: entry.folder,
      name: rawName,
      targetName,
      dir: entry.dir,
      version: oneLine(inspected.manifest.version) || undefined,
      description,
      contents: c,
      usable,
      convertible,
      hasAntigravityManifest: isFile(path.join(entry.dir, '.antigravity-plugin', 'plugin.json')) || isFile(path.join(entry.dir, 'plugin.json')),
      hasMcpConfig: isFile(path.join(entry.dir, 'mcp_config.json')),
      hasIncompatibleAgents,
      notes,
      skipReason,
      convertSkipReason,
    };
  });

  return {
    name: oneLine(manifest.name) || path.basename(root),
    dir: root,
    pluginsRoot,
    manifestPath,
    description: oneLine(manifest.description),
    plugins,
  };
}

/** Builds a clean Antigravity plugin.json manifest from a Claude plugin's .claude-plugin/plugin.json. */
function buildDualUseManifest(plugin: MarketplacePluginInfo): Record<string, unknown> {
  const claudeManifestPath = path.join(plugin.dir, '.claude-plugin', 'plugin.json');
  const existingAgyPath = path.join(plugin.dir, '.antigravity-plugin', 'plugin.json');
  const src = readJsonc(claudeManifestPath);
  const existing = readJsonc(existingAgyPath);

  const manifest: Record<string, unknown> = { ...existing };
  manifest.name = plugin.targetName;
  manifest.version = plugin.version || oneLine(src.version) || oneLine(existing.version) || '1.0.0';
  const displayName = oneLine(src.displayName) || (plugin.name !== plugin.targetName ? plugin.name : '');
  if (displayName) manifest.displayName = displayName;
  const description = oneLine(src.description) || plugin.description;
  if (description) manifest.description = description;
  const author = sanitizeAuthor(src.author);
  if (author) manifest.author = author;
  const homepage = sanitizeHttpsUrl(src.homepage);
  if (homepage) manifest.homepage = homepage;
  const repoUrl = sanitizeHttpsUrl(src.repository) ?? (isObject(src.repository) ? sanitizeHttpsUrl(src.repository.url) : undefined);
  if (repoUrl) manifest.repository = repoUrl;
  return manifest;
}

/** Upserts the marketplace's plugins directory into <agyRoot>/plugins.json, excluding unselected or non-usable folders. */
function upsertPluginsJson(pluginsJsonPath: string, pluginsRoot: string, excludedFolders: string[]): boolean {
  const doc = readJsonc(pluginsJsonPath);
  const entries = Array.isArray(doc.entries) ? [...doc.entries] : [];
  const posixRoot = toPosix(pluginsRoot);
  const targetKey = normalizeKey(pluginsRoot);

  const nextEntry: Record<string, unknown> = { path: posixRoot };
  if (excludedFolders.length) nextEntry.exclude = [...new Set(excludedFolders)].sort((a, b) => a.localeCompare(b));

  let replaced = false;
  const updatedEntries = entries.map(raw => {
    if (!isObject(raw) || typeof raw.path !== 'string') return raw;
    const rawPath = raw.path.trim();
    const resolved = path.isAbsolute(rawPath) || /^[A-Za-z]:[\\/]/.test(rawPath) ? path.resolve(rawPath) : path.resolve(path.dirname(pluginsJsonPath), rawPath);
    if (normalizeKey(resolved) === targetKey) {
      replaced = true;
      return nextEntry;
    }
    return raw;
  });
  if (!replaced) updatedEntries.push(nextEntry);

  const nextDoc: Record<string, unknown> = { ...doc, entries: updatedEntries };
  return writeIfChanged(pluginsJsonPath, JSON.stringify(nextDoc, null, 2) + '\n');
}

/** Computes a deterministic SHA-256 content hash of a Claude plugin directory (ignoring VCS/OS/node_modules noise). */
export function pluginSourceHash(pluginDir: string): string {
  const hash = crypto.createHash('sha256');
  const walk = (rel: string) => {
    const current = rel ? path.join(pluginDir, rel) : pluginDir;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === '.git' || e.name === 'node_modules' || e.name === '.DS_Store') continue;
      const next = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        walk(next);
      } else if (e.isFile()) {
        hash.update(`F:${next}\0`);
        hash.update(fs.readFileSync(path.join(pluginDir, next)));
        hash.update('\0');
      }
    }
  };
  walk('');
  return hash.digest('hex');
}

/** Reads registered Claude marketplaces (both Dual-Use and Convert & Sync) from <agyRoot>/.claude-marketplaces.json. */
export function readRegisteredMarketplaces(agyRoot: string): RegisteredMarketplace[] {
  const file = path.join(agyRoot, MARKETPLACES_REGISTRY_FILE);
  const doc = readJsonc(file);
  if (!Array.isArray(doc.marketplaces)) return [];
  const out: RegisteredMarketplace[] = [];
  for (const raw of doc.marketplaces) {
    if (!isObject(raw)) continue;
    const dir = oneLine(raw.dir);
    const pluginsRoot = oneLine(raw.pluginsRoot);
    const name = oneLine(raw.name);
    if (!dir || !pluginsRoot || !name) continue;
    const mode: MarketplaceMode = raw.mode === 'convert' ? 'convert' : 'dual-use';
    const selectedFolders = Array.isArray(raw.selectedFolders) ? raw.selectedFolders.filter((v): v is string => typeof v === 'string') : [];
    let pluginStates: Record<string, ConvertedPluginState> | undefined;
    if (isObject(raw.pluginStates)) {
      pluginStates = {};
      for (const [folder, rawState] of Object.entries(raw.pluginStates)) {
        if (!isObject(rawState)) continue;
        const targetName = oneLine(rawState.targetName);
        const stateHash = oneLine(rawState.hash);
        if (!targetName || !stateHash) continue;
        pluginStates[folder] = {
          targetName,
          version: oneLine(rawState.version) || undefined,
          hash: stateHash,
        };
      }
    }
    out.push({
      name,
      dir,
      pluginsRoot,
      mode,
      selectedFolders,
      mirrorCommands: raw.mirrorCommands !== false,
      ...(pluginStates ? { pluginStates } : {}),
      updatedAt: oneLine(raw.updatedAt),
    });
  }
  return out;
}

function saveRegisteredMarketplace(agyRoot: string, record: RegisteredMarketplace): string {
  const file = path.join(agyRoot, MARKETPLACES_REGISTRY_FILE);
  const existing = readRegisteredMarketplaces(agyRoot);
  const targetKey = normalizeKey(record.dir);
  const next = existing.filter(m => !(normalizeKey(m.dir) === targetKey && m.mode === record.mode));
  next.push(record);
  next.sort((a, b) => a.name.localeCompare(b.name) || a.mode.localeCompare(b.mode));
  writeIfChanged(file, JSON.stringify({ version: 1, marketplaces: next }, null, 2) + '\n');
  return file;
}

/**
 * Makes a local Claude Code marketplace Dual-Use for Google Antigravity in place:
 * - Writes .antigravity-plugin/plugin.json beside .claude-plugin/plugin.json
 * - Converts .mcp.json -> mcp_config.json (never modifying .mcp.json)
 * - Optionally mirrors commands/*.md -> skills/<slug>/SKILL.md when not already present
 * - Converts standard command hooks (never touching Claude mods/*.mjs or agents/*.md)
 * - Registers the marketplace plugins directory in <agyRoot>/plugins.json
 * - Records the marketplace in <agyRoot>/.claude-marketplaces.json for future syncs
 */
export function enableMarketplaceDualUse(inspection: MarketplaceInspection, options: DualUseOptions): DualUseReport {
  const homeDir = options.homeDir ?? defaultHome();
  const mirrorCommands = options.mirrorCommands !== false;
  const selectedSet = options.selectedFolders
    ? new Set(options.selectedFolders)
    : new Set(inspection.plugins.filter(p => p.usable).map(p => p.folder));

  const results: DualUsePluginResult[] = [];
  const enabledFolders: string[] = [];

  for (const plugin of inspection.plugins) {
    if (!plugin.usable) {
      results.push({ plugin, status: 'skipped', filesWritten: [], notes: plugin.notes, reason: plugin.skipReason ?? 'Not usable in Antigravity.' });
      continue;
    }
    if (!selectedSet.has(plugin.folder)) {
      results.push({ plugin, status: 'skipped', filesWritten: [], notes: plugin.notes, reason: 'Not selected.' });
      continue;
    }

    const filesWritten: string[] = [];
    const notes: string[] = [...plugin.notes];
    const hadManifest = plugin.hasAntigravityManifest;

    try {
      // 1. .antigravity-plugin/plugin.json
      const agyManifestFile = path.join(plugin.dir, '.antigravity-plugin', 'plugin.json');
      const manifest = buildDualUseManifest(plugin);
      if (writeIfChanged(agyManifestFile, JSON.stringify(manifest, null, 2) + '\n')) {
        filesWritten.push('.antigravity-plugin/plugin.json');
      }

      // 2. .mcp.json -> mcp_config.json
      const claudeManifest = readJsonc(path.join(plugin.dir, '.claude-plugin', 'plugin.json'));
      const mcpRaw = readMcpServersFromPlugin(plugin.dir, claudeManifest);
      const convertedServers: Record<string, unknown> = {};
      for (const [name, cfg] of Object.entries(mcpRaw)) {
        const conv = convertMcpServer(cfg, { isPlugin: true, homeDir, pluginRoot: plugin.dir });
        if (conv.importable && conv.server) convertedServers[name] = conv.server;
      }
      if (Object.keys(convertedServers).length) {
        const mcpFile = path.join(plugin.dir, 'mcp_config.json');
        if (writeIfChanged(mcpFile, JSON.stringify({ mcpServers: convertedServers }, null, 2) + '\n')) {
          filesWritten.push('mcp_config.json');
        }
      }

      // 3. Mirror commands/*.md -> skills/<slug>/SKILL.md (only when not already present so hand-authored skills stay intact)
      if (mirrorCommands) {
        const commandsDir = path.join(plugin.dir, 'commands');
        for (const rel of listMarkdownRecursive(commandsDir)) {
          const slug = toSkillSlug(rel.replace(/\.md$/i, '').replace(/\//g, '-'));
          const targetSkillDir = path.join(plugin.dir, 'skills', slug);
          const targetSkillFile = path.join(targetSkillDir, 'SKILL.md');
          if (!isFile(targetSkillFile)) {
            writeSkillFromCommand(path.join(commandsDir, rel), targetSkillDir, slug);
            filesWritten.push(`skills/${slug}/SKILL.md`);
          }
        }
      }

      // 4. Standard command hooks in hooks/hooks.json -> root hooks.json (never writes hooks.json for Claude mods)
      const claudeHooksFile = path.join(plugin.dir, 'hooks', 'hooks.json');
      if (isFile(claudeHooksFile)) {
        const parsed = parseClaudeHooks(readJsonc(claudeHooksFile), './');
        if (parsed.entries.length) {
          const agyHooksFile = path.join(plugin.dir, 'hooks.json');
          if (writeIfChanged(agyHooksFile, JSON.stringify({ [plugin.targetName]: buildAgyHookSpec(parsed.entries) }, null, 2) + '\n')) {
            filesWritten.push('hooks.json');
          }
        }
      }

      enabledFolders.push(plugin.folder);
      const status = !hadManifest ? 'enabled' : filesWritten.length ? 'updated' : 'unchanged';
      results.push({ plugin, status, filesWritten, notes });
    } catch (err) {
      results.push({ plugin, status: 'failed', filesWritten, notes, reason: String((err as Error)?.message ?? err) });
    }
  }

  // Exclude any directory inside pluginsRoot that is not in enabledFolders so Antigravity only loads enabled plugins.
  const enabledSet = new Set(enabledFolders);
  const excludedFolders: string[] = [];
  if (isDir(inspection.pluginsRoot)) {
    for (const entry of fs.readdirSync(inspection.pluginsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      if (!enabledSet.has(entry.name)) excludedFolders.push(entry.name);
    }
  }

  const pluginsJsonPath = path.join(options.agyRoot, 'plugins.json');
  const pluginsJsonUpdated = upsertPluginsJson(pluginsJsonPath, inspection.pluginsRoot, excludedFolders);
  const registryPath = saveRegisteredMarketplace(options.agyRoot, {
    name: inspection.name,
    dir: inspection.dir,
    pluginsRoot: inspection.pluginsRoot,
    mode: 'dual-use',
    selectedFolders: enabledFolders.sort((a, b) => a.localeCompare(b)),
    mirrorCommands,
    updatedAt: new Date().toISOString(),
  });

  return {
    mode: 'dual-use',
    marketplaceName: inspection.name,
    marketplaceDir: inspection.dir,
    pluginsRoot: inspection.pluginsRoot,
    pluginsJsonPath,
    registryPath,
    results,
    excludedFolders,
    pluginsJsonUpdated,
  };
}

/**
 * Converts and syncs a local Claude Code marketplace into native Antigravity plugins under <agyRoot>/plugins/<name>/.
 * - Source Claude marketplace files are never modified.
 * - Converts plugin.json, skills, commands -> skills, agents (mapping Claude tools -> Antigravity tools), rules,
 *   .mcp.json -> mcp_config.json, and standard command hooks -> hooks.json.
 * - Tracks per-plugin source content hashes in <agyRoot>/.claude-marketplaces.json so unchanged plugins are skipped
 *   on subsequent syncs.
 */
export function syncMarketplaceConvert(inspection: MarketplaceInspection, options: ConvertSyncOptions): ConvertSyncReport {
  const homeDir = options.homeDir ?? defaultHome();
  const force = options.force === true;
  const targetPluginsRoot = path.join(options.agyRoot, 'plugins');

  const existingRecord = readRegisteredMarketplaces(options.agyRoot).find(
    m => m.mode === 'convert' && normalizeKey(m.dir) === normalizeKey(inspection.dir),
  );
  const prevStates = existingRecord?.pluginStates ?? {};
  const selectedSet = options.selectedFolders
    ? new Set(options.selectedFolders)
    : new Set(inspection.plugins.filter(p => p.convertible).map(p => p.folder));

  const results: ConvertSyncPluginResult[] = [];
  const nextStates: Record<string, ConvertedPluginState> = {};
  const activeFolders: string[] = [];

  for (const plugin of inspection.plugins) {
    const targetDir = path.join(targetPluginsRoot, plugin.targetName);
    if (!plugin.convertible) {
      results.push({
        plugin,
        status: 'skipped',
        targetDir,
        notes: plugin.notes,
        reason: plugin.convertSkipReason ?? 'Not convertible to Antigravity.',
      });
      continue;
    }
    if (!selectedSet.has(plugin.folder)) {
      results.push({ plugin, status: 'skipped', targetDir, notes: plugin.notes, reason: 'Not selected.' });
      continue;
    }

    const srcHash = pluginSourceHash(plugin.dir);
    const prev = prevStates[plugin.folder];
    const targetExists = isFile(path.join(targetDir, 'plugin.json'));

    if (!force && targetExists && prev && prev.hash === srcHash) {
      activeFolders.push(plugin.folder);
      nextStates[plugin.folder] = prev;
      results.push({ plugin, status: 'unchanged', targetDir, notes: [] });
      continue;
    }

    try {
      const convertNotes = plugin.notes.filter(n => !n.includes('left untouched (string tools:'));
      const writtenNotes = writePluginFromClaude(
        {
          sourcePath: plugin.dir,
          targetPath: targetDir,
          targetName: plugin.targetName,
          version: plugin.version,
          workspacePath: options.workspacePath,
          notes: convertNotes,
        },
        homeDir,
      );
      activeFolders.push(plugin.folder);
      nextStates[plugin.folder] = { targetName: plugin.targetName, version: plugin.version, hash: srcHash };
      results.push({
        plugin,
        status: targetExists ? 'updated' : 'converted',
        targetDir,
        notes: writtenNotes,
      });
    } catch (err) {
      if (prev) nextStates[plugin.folder] = prev;
      results.push({
        plugin,
        status: 'failed',
        targetDir,
        notes: plugin.notes,
        reason: String((err as Error)?.message ?? err),
      });
    }
  }

  const currentFolders = new Set(inspection.plugins.map(p => p.folder));
  const removedFolders = [...selectedSet].filter(f => !currentFolders.has(f)).sort((a, b) => a.localeCompare(b));

  const registryPath = saveRegisteredMarketplace(options.agyRoot, {
    name: inspection.name,
    dir: inspection.dir,
    pluginsRoot: inspection.pluginsRoot,
    mode: 'convert',
    selectedFolders: activeFolders.sort((a, b) => a.localeCompare(b)),
    mirrorCommands: true,
    pluginStates: nextStates,
    updatedAt: new Date().toISOString(),
  });

  return {
    mode: 'convert',
    marketplaceName: inspection.name,
    marketplaceDir: inspection.dir,
    pluginsRoot: inspection.pluginsRoot,
    targetPluginsRoot,
    registryPath,
    results,
    removedFolders,
  };
}

/** Re-syncs every registered marketplace (Dual-Use and Convert & Sync) under <agyRoot>/.claude-marketplaces.json. */
export function syncRegisteredMarketplaces(
  agyRoot: string,
  homeDir = defaultHome(),
  workspacePath?: string,
): { reports: MarketplaceSyncReport[]; missing: RegisteredMarketplace[] } {
  const registered = readRegisteredMarketplaces(agyRoot);
  const reports: MarketplaceSyncReport[] = [];
  const missing: RegisteredMarketplace[] = [];

  for (const reg of registered) {
    if (!isDir(reg.dir)) {
      missing.push(reg);
      continue;
    }
    const inspection = inspectClaudeMarketplace(reg.dir, homeDir);
    if (reg.mode === 'convert') {
      reports.push(
        syncMarketplaceConvert(inspection, {
          agyRoot,
          workspacePath,
          selectedFolders: reg.selectedFolders.length ? reg.selectedFolders : undefined,
          homeDir,
        }),
      );
    } else {
      reports.push(
        enableMarketplaceDualUse(inspection, {
          agyRoot,
          selectedFolders: reg.selectedFolders.length ? reg.selectedFolders : undefined,
          mirrorCommands: reg.mirrorCommands,
          homeDir,
        }),
      );
    }
  }

  return { reports, missing };
}

/** Formats a Convert & Sync run report for an OutputChannel (never logging secret values). */
export function formatConvertSyncReport(report: ConvertSyncReport): string {
  const converted = report.results.filter(r => r.status === 'converted');
  const updated = report.results.filter(r => r.status === 'updated');
  const unchanged = report.results.filter(r => r.status === 'unchanged');
  const skipped = report.results.filter(r => r.status === 'skipped');
  const failed = report.results.filter(r => r.status === 'failed');

  const lines: string[] = [];
  lines.push(`Claude Marketplace Convert & Sync: ${report.marketplaceName}`);
  lines.push(`Source: ${report.marketplaceDir} (unmodified)`);
  lines.push(`Target: ${report.targetPluginsRoot}`);
  lines.push(
    `Result: ${converted.length} converted, ${updated.length} updated, ${unchanged.length} unchanged, ${skipped.length} skipped, ${failed.length} failed`,
  );

  for (const r of [...converted, ...updated]) {
    lines.push(`  + [${r.status}] ${r.plugin.folder} (${summarizePluginContents(r.plugin.contents)}) -> ${r.targetDir}`);
    for (const note of r.notes) lines.push(`      note: ${note}`);
  }
  if (unchanged.length) {
    lines.push(`  = [unchanged] ${unchanged.length} plugin${unchanged.length === 1 ? '' : 's'} already up to date`);
  }
  if (report.removedFolders.length) {
    lines.push(`  ~ [removed from source] ${report.removedFolders.join(', ')}`);
  }
  if (skipped.length) {
    lines.push('');
    lines.push(`Skipped (${skipped.length}):`);
    for (const r of skipped) {
      lines.push(`  - ${r.plugin.folder}: ${r.reason ?? ''}`);
    }
  }
  if (failed.length) {
    lines.push('');
    lines.push(`Failed (${failed.length}):`);
    for (const r of failed) {
      lines.push(`  ! ${r.plugin.folder}: ${r.reason ?? ''}`);
    }
  }
  return lines.join('\n');
}

/** Formats either a Dual-Use or Convert & Sync marketplace report for an OutputChannel. */
export function formatMarketplaceReport(report: MarketplaceSyncReport): string {
  return report.mode === 'convert' ? formatConvertSyncReport(report) : formatDualUseReport(report);
}

/** Formats a Dual-Use run report for an OutputChannel (never logging secret values). */
export function formatDualUseReport(report: DualUseReport): string {
  const enabled = report.results.filter(r => r.status === 'enabled');
  const updated = report.results.filter(r => r.status === 'updated');
  const unchanged = report.results.filter(r => r.status === 'unchanged');
  const skipped = report.results.filter(r => r.status === 'skipped');
  const failed = report.results.filter(r => r.status === 'failed');

  const lines: string[] = [];
  lines.push(`Claude Marketplace Dual-Use: ${report.marketplaceName}`);
  lines.push(`Source: ${report.marketplaceDir}`);
  lines.push(`Registered in: ${report.pluginsJsonPath}${report.pluginsJsonUpdated ? ' (updated)' : ' (unchanged)'}`);
  lines.push(
    `Result: ${enabled.length} enabled, ${updated.length} updated, ${unchanged.length} unchanged, ${skipped.length} skipped, ${failed.length} failed`,
  );

  for (const r of [...enabled, ...updated]) {
    lines.push(`  + [${r.status}] ${r.plugin.folder} (${summarizePluginContents(r.plugin.contents)}): ${r.filesWritten.join(', ') || 'no file changes'}`);
    for (const note of r.notes) lines.push(`      note: ${note}`);
  }
  if (unchanged.length) {
    lines.push(`  = [unchanged] ${unchanged.length} plugin${unchanged.length === 1 ? '' : 's'} already up to date`);
  }
  if (skipped.length) {
    lines.push('');
    lines.push(`Skipped (${skipped.length}):`);
    for (const r of skipped) {
      lines.push(`  - ${r.plugin.folder}: ${r.reason ?? ''}`);
    }
  }
  if (failed.length) {
    lines.push('');
    lines.push(`Failed (${failed.length}):`);
    for (const r of failed) {
      lines.push(`  ! ${r.plugin.folder}: ${r.reason ?? ''}`);
    }
  }
  return lines.join('\n');
}
