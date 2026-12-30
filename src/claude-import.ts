// Analyzes a Claude Code harness across open workspaces, Global (~/.claude, ~/.claude.json) and installed Marketplace
// plugins (~/.claude/plugins), and imports selected items into Google Antigravity's native layout without modifying
// any Claude source files.
import * as fs from 'fs';
import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import { agyConfigDir as defaultAgyConfigDir, home as defaultHome } from './agy-paths';
import { parseMarkdown, readText, serializeMarkdown } from './harness';

export type ClaudeScopeKind = 'workspace' | 'global' | 'marketplace';

export type ClaudeItemKind = 'instructions' | 'rule' | 'skill' | 'command' | 'agent' | 'hook' | 'mcp' | 'plugin';

export interface ClaudeWorkspace {
  name: string;
  path: string;
}

export interface ClaudePluginContents {
  skills: string[];
  commands: string[];
  agents: string[];
  rules: string[];
  mcpServers: string[];
  hooksCount: number;
  hookModules: string[];
}

export interface ConvertedHookEntry {
  event: 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop';
  matcher?: string;
  command: string;
  timeout?: number;
}

export interface ClaudeItem {
  id: string;
  scope: ClaudeScopeKind;
  scopeLabel: string;
  workspacePath?: string;
  marketplace?: string;
  pluginKey?: string;
  pluginScope?: 'user' | 'project' | 'local';
  version?: string;
  enabled?: boolean;
  pluginContents?: ClaudePluginContents;

  kind: ClaudeItemKind;
  name: string;
  targetName: string;
  description: string;
  sourcePath: string;
  targetPath: string;
  existsInAgy: boolean;
  importable: boolean;
  notes: string[];

  /** Converted MCP server config ready for mcp_config.json (never logged in plain text). */
  mcpConfig?: Record<string, unknown>;
  /** Converted Antigravity hook entries ready for hooks.json. */
  hookEntries?: ConvertedHookEntry[];
  hookGroupName?: string;
}

export interface ClaudeMarketplaceInfo {
  name: string;
  source: string;
  installLocation: string;
  installedCount: number;
  availableCount: number;
}

export interface SkippedClaudeItem {
  scope: ClaudeScopeKind;
  scopeLabel: string;
  kind: ClaudeItemKind;
  name: string;
  sourcePath: string;
  reason: string;
}

export interface ClaudeAnalysis {
  claudeDir: string;
  agyConfigDir: string;
  workspaces: ClaudeWorkspace[];
  marketplaces: ClaudeMarketplaceInfo[];
  items: ClaudeItem[];
  skipped: SkippedClaudeItem[];
}

export interface AnalyzeOptions {
  homeDir?: string;
  agyConfigDir?: string;
  workspaces?: ClaudeWorkspace[];
}

export interface ImportOptions {
  overwrite?: boolean;
}

export interface ImportItemResult {
  item: ClaudeItem;
  status: 'imported' | 'skipped' | 'failed';
  targetPath: string;
  reason?: string;
  notes: string[];
}

export interface ImportReport {
  imported: ImportItemResult[];
  skipped: ImportItemResult[];
  failed: ImportItemResult[];
}

type JsonObject = Record<string, unknown>;

const RULE_BYTE_LIMIT = 24_000;
const BUILTIN_AGENT_NAMES = new Set(['self', 'research', 'browser', 'image-generator']);
const DEFAULT_AGENT_TOOLS = ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task', 'search_web'];
const IGNORED_PLUGIN_ENTRIES = new Set(['.git', '.claude-plugin', '.gitignore', 'tests', 'test', 'mods', 'README.md', 'tsconfig.json', '.DS_Store']);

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

function tryReadText(file: string): string | undefined {
  try {
    return readText(file);
  } catch {
    return undefined;
  }
}

function readJsonc(file: string): JsonObject {
  if (!isFile(file)) return {};
  try {
    const parsed = parseJsonc(readText(file), [], { allowTrailingComma: true });
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function normalizePath(p: string): string {
  const resolved = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function samePath(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}

/** Lowercase hyphenated slug matching the Agent Skills spec: /^[a-z0-9]+(-[a-z0-9]+)*$/, max 64 chars. */
export function toSkillSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  return slug || 'skill';
}

/** Valid Antigravity item name: /^[a-z0-9][a-z0-9._-]*$/. */
export function toAssetName(raw: string): string {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '');
  return name || 'item';
}

const oneLine = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function firstParagraph(body: string): string {
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('```') || line.startsWith('---')) continue;
    return line.replace(/^[-*]\s+/, '').slice(0, 240);
  }
  return '';
}

export function listMarkdownRecursive(dir: string, rel = ''): string[] {
  const current = rel ? path.join(dir, rel) : dir;
  if (!isDir(current)) return [];
  const out: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listMarkdownRecursive(dir, nextRel));
    else if (entry.isFile() && /\.md$/i.test(entry.name)) out.push(nextRel);
  }
  return out;
}

export function listSkillDirs(dir: string): { folder: string; dir: string; file: string }[] {
  if (!isDir(dir)) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: { folder: string; dir: string; file: string }[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    const skillFile = path.join(full, 'SKILL.md');
    if (isDir(full) && isFile(skillFile)) out.push({ folder: entry.name, dir: full, file: skillFile });
  }
  return out;
}

function expandBraces(pattern: string): string[] {
  const match = /\{([^{}]+)\}/.exec(pattern);
  if (!match) return [pattern];
  const prefix = pattern.slice(0, match.index);
  const suffix = pattern.slice(match.index + match[0].length);
  return match[1].split(',').flatMap(part => expandBraces(`${prefix}${part.trim()}${suffix}`));
}

/** Converts a Claude rule `paths:` / `globs:` frontmatter value into Antigravity's comma-separated glob string. */
export function convertRuleGlobs(raw: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') list.push(item.trim());
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(',')) list.push(part.trim());
  }
  const out: string[] = [];
  for (const item of list) {
    if (!item) continue;
    for (const expanded of expandBraces(item)) {
      const clean = expanded.replace(/\\/g, '/').replace(/^\.\//, '');
      if (!clean) continue;
      const prefixed = clean.startsWith('**/') || clean.startsWith('/') || clean.startsWith('*') ? clean : `**/${clean}`;
      if (!out.includes(prefixed)) out.push(prefixed);
    }
  }
  return out;
}

/** Maps a Claude Code agent tool grant list to Antigravity native tool names. */
export function mapAgentTools(raw: unknown): { tools: string[]; dropped: string[] } {
  if (raw === undefined || raw === null) return { tools: [...DEFAULT_AGENT_TOOLS], dropped: [] };
  const input: string[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) if (typeof entry === 'string') input.push(entry.trim());
  } else if (typeof raw === 'string') {
    for (const entry of raw.split(',')) input.push(entry.trim());
  }
  const mapped: string[] = [];
  const dropped: string[] = [];
  const add = (tool: string) => {
    if (!mapped.includes(tool)) mapped.push(tool);
  };
  for (const entry of input.filter(Boolean)) {
    const base = entry.split('(')[0].trim();
    switch (base) {
      case 'Read':
      case 'Glob':
      case 'Grep':
      case 'LS':
      case 'read_file':
        add('read_file');
        break;
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit':
      case 'edit_file':
        add('edit_file');
        break;
      case 'Write':
      case 'write_file':
        add('write_file');
        break;
      case 'Bash':
      case 'PowerShell':
      case 'run_command':
        add('run_command');
        add('manage_task');
        break;
      case 'manage_task':
        add('manage_task');
        break;
      case 'WebSearch':
      case 'WebFetch':
      case 'search_web':
        add('search_web');
        break;
      default:
        dropped.push(entry);
        break;
    }
  }
  return { tools: mapped.length ? mapped : ['read_file'], dropped };
}

function mapHookMatcher(matcher: string): string {
  const trimmed = matcher.trim();
  if (!trimmed || trimmed === '*') return '*';
  const parts = trimmed.split('|').map(p => p.trim()).filter(Boolean);
  const mapped: string[] = [];
  const add = (v: string) => {
    if (!mapped.includes(v)) mapped.push(v);
  };
  for (const part of parts) {
    switch (part) {
      case 'Bash':
      case 'PowerShell':
        add('run_command');
        break;
      case 'Read':
      case 'Glob':
      case 'Grep':
        add('read_file');
        break;
      case 'Edit':
      case 'MultiEdit':
        add('edit_file');
        break;
      case 'Write':
        add('write_file');
        break;
      case 'WebSearch':
      case 'WebFetch':
        add('search_web');
        break;
      default:
        add(part);
        break;
    }
  }
  return mapped.join('|');
}

const HOOK_EVENT_MAP: Record<string, ConvertedHookEntry['event']> = {
  SessionStart: 'SessionStart',
  'session.start': 'SessionStart',
  PreToolUse: 'PreToolUse',
  'tool.call': 'PreToolUse',
  PostToolUse: 'PostToolUse',
  Stop: 'Stop',
  'classic.Stop': 'Stop',
};

function quoteArg(arg: string): string {
  return /\s/.test(arg) && !/^["'].*["']$/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function formatHookCommand(handler: JsonObject, pluginRootReplacement?: string): string | undefined {
  if (typeof handler.type === 'string' && handler.type !== 'command') return undefined;
  const cmd = typeof handler.command === 'string' ? handler.command.trim() : '';
  if (!cmd) return undefined;
  const replaceRoot = (text: string) =>
    pluginRootReplacement !== undefined ? text.replace(/\$\{CLAUDE_PLUGIN_ROOT\}[\\/]?/g, pluginRootReplacement) : text;
  const args = Array.isArray(handler.args)
    ? handler.args.filter((a): a is string => typeof a === 'string').map(a => quoteArg(replaceRoot(a)))
    : [];
  const head = replaceRoot(cmd);
  return args.length ? `${head} ${args.join(' ')}` : head;
}

/** Parses Claude Code hooks (either `settings.json`'s `hooks` or a plugin's `hooks/hooks.json`). */
export function parseClaudeHooks(
  raw: unknown,
  pluginRootReplacement?: string,
): { entries: ConvertedHookEntry[]; modules: string[]; skippedEvents: string[]; skippedHandlers: number } {
  const entries: ConvertedHookEntry[] = [];
  const modules: string[] = [];
  const skippedEvents: string[] = [];
  let skippedHandlers = 0;
  if (!isObject(raw)) return { entries, modules, skippedEvents, skippedHandlers };

  if (Array.isArray(raw.modules)) {
    for (const mod of raw.modules) if (typeof mod === 'string' && mod.trim()) modules.push(mod.trim());
  }

  const map = isObject(raw.hooks) ? raw.hooks : raw;
  for (const [eventName, eventEntries] of Object.entries(map)) {
    if (eventName === 'modules' || eventName === 'description' || !Array.isArray(eventEntries)) continue;
    const targetEvent = HOOK_EVENT_MAP[eventName];
    if (!targetEvent) {
      if (!skippedEvents.includes(eventName)) skippedEvents.push(eventName);
      continue;
    }
    for (const item of eventEntries) {
      if (!isObject(item)) continue;
      if (Array.isArray(item.hooks)) {
        const matcher = typeof item.matcher === 'string' ? mapHookMatcher(item.matcher) : '*';
        for (const handler of item.hooks) {
          if (!isObject(handler)) continue;
          const command = formatHookCommand(handler, pluginRootReplacement);
          if (!command) {
            skippedHandlers++;
            continue;
          }
          const timeout = typeof handler.timeout === 'number' ? handler.timeout : undefined;
          entries.push({ event: targetEvent, matcher: targetEvent === 'PreToolUse' || targetEvent === 'PostToolUse' ? matcher : undefined, command, timeout });
        }
      } else {
        const command = formatHookCommand(item, pluginRootReplacement);
        if (!command) {
          skippedHandlers++;
          continue;
        }
        const timeout = typeof item.timeout === 'number' ? item.timeout : undefined;
        entries.push({
          event: targetEvent,
          matcher: targetEvent === 'PreToolUse' || targetEvent === 'PostToolUse' ? '*' : undefined,
          command,
          timeout,
        });
      }
    }
  }
  return { entries, modules, skippedEvents, skippedHandlers };
}

function readableTitle(varName: string): string {
  return varName
    .split(/[_-]+/)
    .filter(Boolean)
    .map(part => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

interface VariableDecl {
  name: string;
  title: string;
  description: string;
}

function rewritePluginVars(value: string, vars: Map<string, VariableDecl>): string {
  // Rewrite ${env:VAR}, ${VAR:-default}, ${VAR}, $VAR into ${VAR} and record variable declarations.
  let out = value.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
    if (!vars.has(name)) vars.set(name, { name, title: readableTitle(name), description: `Value for ${name}` });
    return `\${${name}}`;
  });
  out = out.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_, name: string, def: string) => {
    if (!vars.has(name)) {
      vars.set(name, {
        name,
        title: readableTitle(name),
        description: def ? `Value for ${name} (default: ${def})` : `Value for ${name}`,
      });
    }
    return `\${${name}}`;
  });
  out = out.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
    if (name === 'CLAUDE_PLUGIN_ROOT' || name === 'PLUGIN_ROOT' || name === 'PLUGIN_DATA') return `\${${name}}`;
    if (!vars.has(name)) vars.set(name, { name, title: readableTitle(name), description: `Value for ${name}` });
    return `\${${name}}`;
  });
  return out;
}

function isPassThroughEnv(key: string, value: string): boolean {
  return value === `\${${key}}` || value === `$${key}` || value === `\${env:${key}}`;
}

/** Converts one Claude MCP server definition into Antigravity's mcp_config.json server schema. */
export function convertMcpServer(
  raw: unknown,
  opts: { isPlugin: boolean; homeDir: string; workspacePath?: string; pluginRoot?: string },
): { server?: Record<string, unknown>; importable: boolean; summary: string; notes: string[] } {
  if (!isObject(raw)) return { importable: false, summary: '', notes: ['Invalid MCP server definition.'] };
  const notes: string[] = [];
  const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : undefined;
  const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : typeof raw.serverUrl === 'string' ? raw.serverUrl.trim() : undefined;

  if (type === 'sse' || (rawUrl && /\/sse\/?$/i.test(rawUrl))) {
    return {
      importable: false,
      summary: rawUrl ?? 'sse',
      notes: [`Legacy SSE transport is not supported by Antigravity; wrap with "npx -y mcp-remote ${rawUrl ?? '<url>'}" instead.`],
    };
  }

  if (raw.headersHelper !== undefined) notes.push('Dropped Claude-only headersHelper.');

  const resolveTokens = (text: string): string => {
    let next = text;
    if (opts.pluginRoot) next = next.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, opts.pluginRoot);
    if (opts.workspacePath) next = next.replace(/\$\{workspaceFolder\}/g, opts.workspacePath);
    return next;
  };

  const vars = new Map<string, VariableDecl>();
  const transformStr = (text: string): string => {
    const resolved = resolveTokens(text);
    return opts.isPlugin ? rewritePluginVars(resolved, vars) : resolved;
  };

  const out: Record<string, unknown> = {};
  let summary = '';

  if (typeof raw.command === 'string' && raw.command.trim()) {
    out.command = transformStr(raw.command.trim());
    const args = Array.isArray(raw.args) ? raw.args.filter((a): a is string => typeof a === 'string').map(transformStr) : [];
    if (args.length) out.args = args;
    summary = [out.command, ...args].join(' ');
    if (typeof raw.cwd === 'string' && raw.cwd.trim()) {
      let cwd = resolveTokens(raw.cwd.trim()).replace(/^\$HOME(?=[\\/]|$)/, opts.homeDir).replace(/^~(?=[\\/]|$)/, opts.homeDir);
      if (!path.isAbsolute(cwd) && opts.workspacePath) cwd = path.resolve(opts.workspacePath, cwd);
      out.cwd = cwd;
    }
    if (isObject(raw.env)) {
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.env)) {
        if (typeof v !== 'string') continue;
        if (opts.isPlugin && isPassThroughEnv(k, v)) continue;
        env[k] = transformStr(v);
      }
      if (Object.keys(env).length) out.env = env;
    }
  } else if (rawUrl) {
    out.url = transformStr(rawUrl);
    summary = rawUrl.split('?')[0];
    if (isObject(raw.headers)) {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.headers)) {
        if (typeof v !== 'string') continue;
        headers[k] = transformStr(v);
      }
      if (Object.keys(headers).length) out.headers = headers;
    }
  } else {
    return { importable: false, summary: '', notes: ['MCP server has neither command nor url.'] };
  }

  if (typeof raw.disabled === 'boolean') out.disabled = raw.disabled;
  if (vars.size) {
    out.variables = [...vars.values()];
    notes.push(`Requires plugin variables: ${[...vars.keys()].join(', ')}.`);
  }

  return { server: out, importable: true, summary, notes };
}

function existingMcpNames(file: string): Set<string> {
  const doc = readJsonc(file);
  const servers = isObject(doc.mcpServers) ? doc.mcpServers : {};
  return new Set(Object.keys(servers));
}

function existingHookGroups(file: string): Set<string> {
  return new Set(Object.keys(readJsonc(file)));
}

function existingPlugin(dir: string): boolean {
  return (
    isFile(path.join(dir, 'plugin.json')) ||
    isFile(path.join(dir, '.antigravity-plugin', 'plugin.json')) ||
    isFile(path.join(dir, '.gemini-plugin', 'plugin.json'))
  );
}

export function inspectPluginDir(dir: string, targetDir: string, homeDir: string): {
  manifest: JsonObject;
  contents: ClaudePluginContents;
  notes: string[];
} {
  const manifestPath = [path.join(dir, '.claude-plugin', 'plugin.json'), path.join(dir, 'plugin.json')].find(isFile);
  const manifest = manifestPath ? readJsonc(manifestPath) : {};

  const skills = listSkillDirs(path.join(dir, 'skills')).map(s => s.folder);
  const commands = listMarkdownRecursive(path.join(dir, 'commands')).map(rel => toSkillSlug(rel.replace(/\.md$/i, '').replace(/\//g, '-')));
  const agents = listMarkdownRecursive(path.join(dir, 'agents')).map(rel => rel.replace(/\.md$/i, '').replace(/\//g, '-'));
  const rules = listMarkdownRecursive(path.join(dir, 'rules')).map(rel => rel.replace(/\.md$/i, '').replace(/\//g, '-'));

  const notes: string[] = [];
  const mcpServers: string[] = [];
  const mcpRaw = readMcpServersFromPlugin(dir, manifest);
  for (const [name, cfg] of Object.entries(mcpRaw)) {
    mcpServers.push(name);
    const conv = convertMcpServer(cfg, { isPlugin: true, homeDir, pluginRoot: targetDir });
    if (!conv.importable) notes.push(`MCP "${name}": ${conv.notes[0]}`);
    else for (const n of conv.notes) notes.push(`MCP "${name}": ${n}`);
  }

  let hooksCount = 0;
  let hookModules: string[] = [];
  const hooksFile = [path.join(dir, 'hooks', 'hooks.json'), path.join(dir, 'hooks.json')].find(isFile);
  if (hooksFile) {
    const parsed = parseClaudeHooks(readJsonc(hooksFile), './');
    hooksCount = parsed.entries.length;
    hookModules = parsed.modules;
    if (hookModules.length) notes.push(`Skipped ${hookModules.length} Claude hook module(s) (requires rewrite for Antigravity).`);
    if (parsed.skippedEvents.length) notes.push(`Skipped unsupported hook event(s): ${parsed.skippedEvents.join(', ')}.`);
  }

  return {
    manifest,
    contents: { skills, commands, agents, rules, mcpServers, hooksCount, hookModules },
    notes,
  };
}

export function readMcpServersFromPlugin(dir: string, manifest: JsonObject): Record<string, unknown> {
  const fromFile = readJsonc(path.join(dir, '.mcp.json'));
  const fileServers = isObject(fromFile.mcpServers) ? fromFile.mcpServers : {};
  const manifestServers = isObject(manifest.mcpServers) ? manifest.mcpServers : {};
  return { ...manifestServers, ...fileServers };
}

export function summarizePluginContents(contents: ClaudePluginContents): string {
  const parts: string[] = [];
  if (contents.skills.length) parts.push(`${contents.skills.length} skill${contents.skills.length === 1 ? '' : 's'}`);
  if (contents.commands.length) parts.push(`${contents.commands.length} command${contents.commands.length === 1 ? '' : 's'}`);
  if (contents.agents.length) parts.push(`${contents.agents.length} agent${contents.agents.length === 1 ? '' : 's'}`);
  if (contents.rules.length) parts.push(`${contents.rules.length} rule${contents.rules.length === 1 ? '' : 's'}`);
  if (contents.mcpServers.length) parts.push(`${contents.mcpServers.length} MCP`);
  if (contents.hooksCount) parts.push(`${contents.hooksCount} hook${contents.hooksCount === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function readEnabledPluginsMap(file: string): Record<string, boolean> {
  const doc = readJsonc(file);
  const raw = doc.enabledPlugins;
  if (!isObject(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'boolean') out[k] = v;
  return out;
}

/** Scans and analyzes the Claude Code harness across open workspaces, Global (~/.claude, ~/.claude.json) and Marketplace plugins. */
export function analyzeClaudeHarness(options: AnalyzeOptions = {}): ClaudeAnalysis {
  const homeDir = options.homeDir ?? defaultHome();
  const claudeDir = path.join(homeDir, '.claude');
  const claudeJsonFile = path.join(homeDir, '.claude.json');
  const agyConfig = options.agyConfigDir ?? defaultAgyConfigDir();
  const workspaces = options.workspaces ?? [];

  const items: ClaudeItem[] = [];
  const skipped: SkippedClaudeItem[] = [];
  const claudeJson = readJsonc(claudeJsonFile);

  // Helper to scan a standard Claude scope directory (workspace .claude or global ~/.claude)
  const scanClaudeDir = (params: {
    scope: 'workspace' | 'global';
    scopeLabel: string;
    claudeRoot: string;
    agyRoot: string;
    workspacePath?: string;
    mcpTargetFile: string;
    mcpIsPlugin: boolean;
    agentPluginDir: string;
    hookGroupName: string;
  }) => {
    const { scope, scopeLabel, claudeRoot, agyRoot, workspacePath, mcpTargetFile, mcpIsPlugin, agentPluginDir, hookGroupName } = params;

    // 1. Rules
    const rulesDir = path.join(claudeRoot, 'rules');
    for (const rel of listMarkdownRecursive(rulesDir)) {
      const sourcePath = path.join(rulesDir, rel);
      const rawName = rel.replace(/\.md$/i, '').replace(/\//g, '-');
      const targetName = toAssetName(rawName);
      const targetPath = path.join(agyRoot, 'rules', `${targetName}.md`);
      const text = tryReadText(sourcePath);
      if (text === undefined) continue;
      const doc = parseMarkdown(text);
      const globs = convertRuleGlobs(doc.data.paths ?? doc.data.globs);
      const notes: string[] = [];
      if (Buffer.byteLength(text, 'utf8') > RULE_BYTE_LIMIT) notes.push(`Exceeds Antigravity's 24 KB rule limit.`);
      items.push({
        id: `${scope}|${scopeLabel}|rule:${targetName}`,
        scope,
        scopeLabel,
        workspacePath,
        kind: 'rule',
        name: rawName,
        targetName,
        description: oneLine(doc.data.description) || (globs.length ? `globs: ${globs.join(', ')}` : 'always_on'),
        sourcePath,
        targetPath,
        existsInAgy: isFile(targetPath),
        importable: true,
        notes,
      });
    }

    // 2. Skills
    const skillsDir = path.join(claudeRoot, 'skills');
    for (const skill of listSkillDirs(skillsDir)) {
      const targetName = toSkillSlug(skill.folder);
      const targetPath = path.join(agyRoot, 'skills', targetName);
      const skillText = tryReadText(skill.file);
      if (skillText === undefined) continue;
      const doc = parseMarkdown(skillText);
      const notes: string[] = [];
      if (targetName !== skill.folder) notes.push(`Folder renamed to "${targetName}" to match Agent Skills spec.`);
      if (!oneLine(doc.data.description)) notes.push('Missing description in frontmatter; will derive from body.');
      items.push({
        id: `${scope}|${scopeLabel}|skill:${targetName}`,
        scope,
        scopeLabel,
        workspacePath,
        kind: 'skill',
        name: skill.folder,
        targetName,
        description: oneLine(doc.data.description) || firstParagraph(doc.body),
        sourcePath: skill.dir,
        targetPath,
        existsInAgy: isFile(path.join(targetPath, 'SKILL.md')),
        importable: true,
        notes,
      });
    }

    // 3. Commands -> Skills
    const commandsDir = path.join(claudeRoot, 'commands');
    for (const rel of listMarkdownRecursive(commandsDir)) {
      const sourcePath = path.join(commandsDir, rel);
      const rawName = rel.replace(/\.md$/i, '').replace(/\//g, '-');
      const targetName = toSkillSlug(rawName);
      const targetPath = path.join(agyRoot, 'skills', targetName);
      const cmdText = tryReadText(sourcePath);
      if (cmdText === undefined) continue;
      const doc = parseMarkdown(cmdText);
      const notes: string[] = ['Converted from Claude slash command to Antigravity skill.'];
      if (doc.data['argument-hint'] !== undefined || doc.data['disable-model-invocation'] !== undefined) {
        notes.push('Dropped Claude-only command frontmatter.');
      }
      items.push({
        id: `${scope}|${scopeLabel}|command:${targetName}`,
        scope,
        scopeLabel,
        workspacePath,
        kind: 'command',
        name: rawName,
        targetName,
        description: oneLine(doc.data.description) || firstParagraph(doc.body),
        sourcePath,
        targetPath,
        existsInAgy: isFile(path.join(targetPath, 'SKILL.md')),
        importable: true,
        notes,
      });
    }

    // 4. Agents -> Plugin agents
    const agentsDir = path.join(claudeRoot, 'agents');
    for (const rel of listMarkdownRecursive(agentsDir)) {
      const sourcePath = path.join(agentsDir, rel);
      const agentText = tryReadText(sourcePath);
      if (agentText === undefined) continue;
      const doc = parseMarkdown(agentText);
      const rawName = oneLine(doc.data.name) || rel.replace(/\.md$/i, '').replace(/\//g, '-');
      let targetName = toAssetName(rawName);
      const notes: string[] = [];
      if (BUILTIN_AGENT_NAMES.has(targetName)) {
        targetName = `claude-${targetName}`;
        notes.push(`Renamed to "${targetName}" to avoid clashing with Antigravity built-in agent.`);
      }
      const { dropped } = mapAgentTools(doc.data.tools);
      if (dropped.length) notes.push(`Dropped unmapped Claude tool(s): ${dropped.join(', ')}.`);
      const targetPath = path.join(agentPluginDir, 'agents', `${targetName}.md`);
      items.push({
        id: `${scope}|${scopeLabel}|agent:${targetName}`,
        scope,
        scopeLabel,
        workspacePath,
        kind: 'agent',
        name: rawName,
        targetName,
        description: oneLine(doc.data.description) || firstParagraph(doc.body),
        sourcePath,
        targetPath,
        existsInAgy: isFile(targetPath),
        importable: true,
        notes,
      });
    }

    // 5. Hooks from settings.json and settings.local.json
    const hookFiles = [path.join(claudeRoot, 'settings.json'), path.join(claudeRoot, 'settings.local.json')].filter(isFile);
    const allHookEntries: ConvertedHookEntry[] = [];
    const hookNotes: string[] = [];
    const hookSources: string[] = [];
    for (const hf of hookFiles) {
      const settings = readJsonc(hf);
      if (!isObject(settings.hooks)) continue;
      hookSources.push(hf);
      const parsed = parseClaudeHooks(settings.hooks);
      allHookEntries.push(...parsed.entries);
      if (parsed.modules.length) hookNotes.push(`Skipped ${parsed.modules.length} Claude hook module(s).`);
      if (parsed.skippedEvents.length) hookNotes.push(`Skipped unsupported event(s): ${parsed.skippedEvents.join(', ')}.`);
      if (parsed.skippedHandlers) hookNotes.push(`Skipped ${parsed.skippedHandlers} non-command hook handler(s).`);
    }
    if (allHookEntries.length) {
      const targetPath = path.join(agyRoot, 'hooks.json');
      const existingGroups = existingHookGroups(targetPath);
      items.push({
        id: `${scope}|${scopeLabel}|hook:${hookGroupName}`,
        scope,
        scopeLabel,
        workspacePath,
        kind: 'hook',
        name: `${hookGroupName} (${allHookEntries.length})`,
        targetName: hookGroupName,
        description: `${allHookEntries.length} hook handler${allHookEntries.length === 1 ? '' : 's'}`,
        sourcePath: hookSources[0],
        targetPath,
        existsInAgy: existingGroups.has(hookGroupName),
        importable: true,
        notes: hookNotes,
        hookEntries: allHookEntries,
        hookGroupName,
      });
    } else if (hookSources.length && hookNotes.length) {
      skipped.push({
        scope,
        scopeLabel,
        kind: 'hook',
        name: hookGroupName,
        sourcePath: hookSources[0],
        reason: hookNotes.join(' '),
      });
    }

    // Helper for MCP servers
    const existingMcp = existingMcpNames(mcpTargetFile);
    return { existingMcp, mcpTargetFile, mcpIsPlugin };
  };

  // === 1. WORKSPACE SCOPES ===
  for (const ws of workspaces) {
    const scopeLabel = `Workspace (${ws.name})`;
    const wsAgyRoot = path.join(ws.path, '.agents');
    const wsClaudeRoot = path.join(ws.path, '.claude');
    const wsImportPlugin = path.join(wsAgyRoot, 'plugins', 'claude-import');
    const wsMcpTarget = path.join(wsImportPlugin, 'mcp_config.json');

    // Workspace instruction files: CLAUDE.md -> GEMINI.md, .claude/CLAUDE.md & CLAUDE.local.md -> .agents/rules/
    const wsInstructions: { source: string; name: string; targetName: string; targetPath: string }[] = [
      { source: path.join(ws.path, 'CLAUDE.md'), name: 'CLAUDE.md', targetName: 'GEMINI.md', targetPath: path.join(ws.path, 'GEMINI.md') },
      { source: path.join(wsClaudeRoot, 'CLAUDE.md'), name: '.claude/CLAUDE.md', targetName: 'claude-project', targetPath: path.join(wsAgyRoot, 'rules', 'claude-project.md') },
      { source: path.join(ws.path, 'CLAUDE.local.md'), name: 'CLAUDE.local.md', targetName: 'claude-local', targetPath: path.join(wsAgyRoot, 'rules', 'claude-local.md') },
    ];
    for (const inst of wsInstructions) {
      if (!isFile(inst.source)) continue;
      const text = tryReadText(inst.source);
      if (text === undefined) continue;
      const notes: string[] = [];
      if (Buffer.byteLength(text, 'utf8') > RULE_BYTE_LIMIT) notes.push(`Exceeds Antigravity's 24 KB rule limit.`);
      items.push({
        id: `workspace|${scopeLabel}|instructions:${inst.targetName}`,
        scope: 'workspace',
        scopeLabel,
        workspacePath: ws.path,
        kind: 'instructions',
        name: inst.name,
        targetName: inst.targetName,
        description: firstParagraph(text) || 'Workspace Claude instructions',
        sourcePath: inst.source,
        targetPath: inst.targetPath,
        existsInAgy: isFile(inst.targetPath),
        importable: true,
        notes,
      });
    }

    const { existingMcp } = scanClaudeDir({
      scope: 'workspace',
      scopeLabel,
      claudeRoot: wsClaudeRoot,
      agyRoot: wsAgyRoot,
      workspacePath: ws.path,
      mcpTargetFile: wsMcpTarget,
      mcpIsPlugin: true,
      agentPluginDir: wsImportPlugin,
      hookGroupName: 'claude-workspace',
    });

    // Workspace MCP servers: <ws>/.mcp.json + ~/.claude.json projects[<ws>].mcpServers
    const wsMcpSources: { source: string; servers: Record<string, unknown> }[] = [];
    const dotMcp = path.join(ws.path, '.mcp.json');
    if (isFile(dotMcp)) {
      const doc = readJsonc(dotMcp);
      if (isObject(doc.mcpServers)) wsMcpSources.push({ source: dotMcp, servers: doc.mcpServers });
    }
    if (isObject(claudeJson.projects)) {
      for (const [projPath, projCfg] of Object.entries(claudeJson.projects)) {
        if (!samePath(projPath, ws.path) || !isObject(projCfg) || !isObject(projCfg.mcpServers)) continue;
        wsMcpSources.push({ source: claudeJsonFile, servers: projCfg.mcpServers });
      }
    }
    const seenWsMcp = new Set<string>();
    for (const src of wsMcpSources) {
      for (const [name, cfg] of Object.entries(src.servers)) {
        if (seenWsMcp.has(name)) continue;
        seenWsMcp.add(name);
        const conv = convertMcpServer(cfg, { isPlugin: true, homeDir, workspacePath: ws.path });
        if (!conv.importable) {
          skipped.push({ scope: 'workspace', scopeLabel, kind: 'mcp', name, sourcePath: src.source, reason: conv.notes.join(' ') });
          continue;
        }
        items.push({
          id: `workspace|${scopeLabel}|mcp:${name}`,
          scope: 'workspace',
          scopeLabel,
          workspacePath: ws.path,
          kind: 'mcp',
          name,
          targetName: name,
          description: conv.summary,
          sourcePath: src.source,
          targetPath: wsMcpTarget,
          existsInAgy: existingMcp.has(name),
          importable: true,
          notes: conv.notes,
          mcpConfig: conv.server,
        });
      }
    }

    // Repo-local Claude plugins: root .claude-plugin/plugin.json or <ws>/plugins/<name>/.claude-plugin/plugin.json
    const repoPluginDirs: { dir: string; fallbackName: string }[] = [];
    if (isFile(path.join(ws.path, '.claude-plugin', 'plugin.json'))) {
      repoPluginDirs.push({ dir: ws.path, fallbackName: ws.name });
    }
    const repoPluginsDir = path.join(ws.path, 'plugins');
    if (isDir(repoPluginsDir)) {
      for (const entry of fs.readdirSync(repoPluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const pDir = path.join(repoPluginsDir, entry.name);
        if (isFile(path.join(pDir, '.claude-plugin', 'plugin.json'))) repoPluginDirs.push({ dir: pDir, fallbackName: entry.name });
      }
    }
    for (const { dir: pDir, fallbackName } of repoPluginDirs) {
      const targetName = toAssetName(fallbackName);
      const targetPath = path.join(wsAgyRoot, 'plugins', targetName);
      const { manifest, contents, notes } = inspectPluginDir(pDir, targetPath, homeDir);
      items.push({
        id: `workspace|${scopeLabel}|plugin:${targetName}`,
        scope: 'workspace',
        scopeLabel,
        workspacePath: ws.path,
        kind: 'plugin',
        name: oneLine(manifest.name) || fallbackName,
        targetName,
        version: oneLine(manifest.version) || undefined,
        description: oneLine(manifest.description) || summarizePluginContents(contents),
        sourcePath: pDir,
        targetPath,
        existsInAgy: existingPlugin(targetPath),
        importable: true,
        pluginContents: contents,
        notes,
      });
    }
  }

  // === 2. GLOBAL (USER) SCOPE ===
  const globalLabel = 'Global (~/.claude)';
  const globalMcpTarget = path.join(agyConfig, 'mcp_config.json');
  const globalImportPlugin = path.join(agyConfig, 'plugins', 'claude-import');

  const globalClaudeMd = path.join(claudeDir, 'CLAUDE.md');
  if (isFile(globalClaudeMd)) {
    const text = tryReadText(globalClaudeMd);
    if (text !== undefined) {
      const targetPath = path.join(agyConfig, 'rules', 'claude.md');
      const notes: string[] = [];
      if (Buffer.byteLength(text, 'utf8') > RULE_BYTE_LIMIT) {
        notes.push(`Size is ${(Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)} KB; Antigravity caps rule files at 24 KB.`);
      }
      items.push({
        id: `global|${globalLabel}|instructions:claude`,
        scope: 'global',
        scopeLabel: globalLabel,
        kind: 'instructions',
        name: 'CLAUDE.md',
        targetName: 'claude',
        description: firstParagraph(text) || 'Global Claude instructions',
        sourcePath: globalClaudeMd,
        targetPath,
        existsInAgy: isFile(targetPath),
        importable: true,
        notes,
      });
    }
  }

  const { existingMcp: existingGlobalMcp } = scanClaudeDir({
    scope: 'global',
    scopeLabel: globalLabel,
    claudeRoot: claudeDir,
    agyRoot: agyConfig,
    mcpTargetFile: globalMcpTarget,
    mcpIsPlugin: false,
    agentPluginDir: globalImportPlugin,
    hookGroupName: 'claude-global',
  });

  if (isObject(claudeJson.mcpServers)) {
    for (const [name, cfg] of Object.entries(claudeJson.mcpServers)) {
      const conv = convertMcpServer(cfg, { isPlugin: false, homeDir });
      if (!conv.importable) {
        skipped.push({ scope: 'global', scopeLabel: globalLabel, kind: 'mcp', name, sourcePath: claudeJsonFile, reason: conv.notes.join(' ') });
        continue;
      }
      items.push({
        id: `global|${globalLabel}|mcp:${name}`,
        scope: 'global',
        scopeLabel: globalLabel,
        kind: 'mcp',
        name,
        targetName: name,
        description: conv.summary,
        sourcePath: claudeJsonFile,
        targetPath: globalMcpTarget,
        existsInAgy: existingGlobalMcp.has(name),
        importable: true,
        notes: conv.notes,
        mcpConfig: conv.server,
      });
    }
  }

  // === 3. MARKETPLACE / INSTALLED PLUGINS SCOPE ===
  const pluginsRoot = path.join(claudeDir, 'plugins');
  const knownMarketplacesDoc = readJsonc(path.join(pluginsRoot, 'known_marketplaces.json'));
  const installedPluginsDoc = readJsonc(path.join(pluginsRoot, 'installed_plugins.json'));
  const globalEnabled = {
    ...readEnabledPluginsMap(path.join(claudeDir, 'settings.json')),
    ...readEnabledPluginsMap(path.join(claudeDir, 'settings.local.json')),
  };
  const wsEnabledByPath = new Map<string, Record<string, boolean>>();
  for (const ws of workspaces) {
    wsEnabledByPath.set(normalizePath(ws.path), {
      ...readEnabledPluginsMap(path.join(ws.path, '.claude', 'settings.json')),
      ...readEnabledPluginsMap(path.join(ws.path, '.claude', 'settings.local.json')),
    });
  }

  const marketplaceInfoMap = new Map<string, ClaudeMarketplaceInfo>();
  for (const [mpName, rawMp] of Object.entries(knownMarketplacesDoc)) {
    if (!isObject(rawMp)) continue;
    const installLocation = typeof rawMp.installLocation === 'string' ? rawMp.installLocation : '';
    const src = isObject(rawMp.source)
      ? typeof rawMp.source.repo === 'string'
        ? rawMp.source.repo
        : typeof rawMp.source.path === 'string'
          ? rawMp.source.path
          : String(rawMp.source.source ?? '')
      : '';
    let availableCount = 0;
    if (installLocation) {
      const mpManifest = readJsonc(path.join(installLocation, '.claude-plugin', 'marketplace.json'));
      if (Array.isArray(mpManifest.plugins)) availableCount = mpManifest.plugins.length;
    }
    marketplaceInfoMap.set(mpName, { name: mpName, source: src, installLocation, installedCount: 0, availableCount });
  }

  const installedPlugins = isObject(installedPluginsDoc.plugins) ? installedPluginsDoc.plugins : {};
  const seenPluginTargets = new Set<string>();

  for (const [pluginKey, rawEntries] of Object.entries(installedPlugins).sort(([a], [b]) => a.localeCompare(b))) {
    const entries = Array.isArray(rawEntries) ? rawEntries : isObject(rawEntries) ? [rawEntries] : [];
    const atIndex = pluginKey.lastIndexOf('@');
    const pluginName = atIndex > 0 ? pluginKey.slice(0, atIndex) : pluginKey;
    const marketplace = atIndex > 0 ? pluginKey.slice(atIndex + 1) : 'unknown';

    for (const rawEntry of entries) {
      if (!isObject(rawEntry)) continue;
      const entryScope = (typeof rawEntry.scope === 'string' ? rawEntry.scope : 'user') as 'user' | 'project' | 'local';
      const projectPath = typeof rawEntry.projectPath === 'string' ? rawEntry.projectPath : undefined;

      // Filter: include user-scoped plugins and project/local plugins belonging to an open workspace.
      let matchedWs: ClaudeWorkspace | undefined;
      if (entryScope === 'project' || entryScope === 'local') {
        if (!projectPath) continue;
        matchedWs = workspaces.find(w => samePath(w.path, projectPath));
        if (!matchedWs) continue;
      }

      const targetName = toAssetName(pluginName);
      const targetPath = matchedWs
        ? path.join(matchedWs.path, '.agents', 'plugins', targetName)
        : path.join(agyConfig, 'plugins', targetName);
      const dedupKey = normalizePath(targetPath);
      if (seenPluginTargets.has(dedupKey)) continue;
      seenPluginTargets.add(dedupKey);

      let mpInfo = marketplaceInfoMap.get(marketplace);
      if (!mpInfo) {
        mpInfo = { name: marketplace, source: 'directory', installLocation: '', installedCount: 0, availableCount: 0 };
        marketplaceInfoMap.set(marketplace, mpInfo);
      }
      mpInfo.installedCount++;

      // Resolve installPath, falling back to marketplace installLocation + relativeSource if cache folder is missing.
      let installPath = typeof rawEntry.installPath === 'string' ? rawEntry.installPath : '';
      if (!isDir(installPath) && mpInfo?.installLocation && isObject(rawEntry.entryDeclarations) && typeof rawEntry.entryDeclarations.relativeSource === 'string') {
        const fallback = path.resolve(mpInfo.installLocation, rawEntry.entryDeclarations.relativeSource);
        if (isDir(fallback)) installPath = fallback;
      }

      const scopeLabel = matchedWs ? `Marketplace (${marketplace} · ${matchedWs.name})` : `Marketplace (${marketplace})`;
      const enabledMap = matchedWs ? wsEnabledByPath.get(normalizePath(matchedWs.path)) ?? {} : globalEnabled;
      const enabled = pluginKey in enabledMap ? enabledMap[pluginKey] : true;

      if (!installPath || !isDir(installPath)) {
        skipped.push({
          scope: 'marketplace',
          scopeLabel,
          kind: 'plugin',
          name: pluginName,
          sourcePath: installPath || path.join(pluginsRoot, 'installed_plugins.json'),
          reason: 'Plugin cache folder does not exist on disk.',
        });
        continue;
      }

      const { manifest, contents, notes } = inspectPluginDir(installPath, targetPath, homeDir);
      const hasImportableContent =
        contents.skills.length > 0 ||
        contents.commands.length > 0 ||
        contents.agents.length > 0 ||
        contents.rules.length > 0 ||
        contents.mcpServers.length > 0 ||
        contents.hooksCount > 0;
      if (!hasImportableContent) {
        skipped.push({
          scope: 'marketplace',
          scopeLabel,
          kind: 'plugin',
          name: oneLine(manifest.name) || pluginName,
          sourcePath: installPath,
          reason: contents.hookModules.length
            ? `Only contains ${contents.hookModules.length} Claude hook module(s) (requires rewrite for Antigravity).`
            : 'Plugin has no Antigravity-compatible skills, commands, agents, rules, hooks, or MCP servers.',
        });
        continue;
      }
      const version = oneLine(rawEntry.version) || oneLine(manifest.version) || undefined;
      const summary = summarizePluginContents(contents);
      const description = oneLine(manifest.description) || summary;
      if (!enabled) notes.push('Disabled in Claude settings.');

      items.push({
        id: `marketplace|${pluginKey}|${matchedWs ? matchedWs.name : 'user'}`,
        scope: 'marketplace',
        scopeLabel,
        workspacePath: matchedWs?.path,
        marketplace,
        pluginKey,
        pluginScope: entryScope,
        version,
        enabled,
        pluginContents: contents,
        kind: 'plugin',
        name: oneLine(manifest.name) || pluginName,
        targetName,
        description,
        sourcePath: installPath,
        targetPath,
        existsInAgy: existingPlugin(targetPath),
        importable: true,
        notes,
      });
    }
  }

  return {
    claudeDir,
    agyConfigDir: agyConfig,
    workspaces,
    marketplaces: [...marketplaceInfoMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    items,
    skipped,
  };
}

// ============================================================================
// Writers / Converters
// ============================================================================

function ensureClaudeImportPlugin(pluginDir: string, scopeLabel: string): void {
  const manifestPath = path.join(pluginDir, 'plugin.json');
  if (isFile(manifestPath)) return;
  fs.mkdirSync(pluginDir, { recursive: true });
  const manifest = {
    name: path.basename(pluginDir),
    displayName: 'Imported from Claude',
    version: '1.0.0',
    description: `Agents and MCP servers imported from Claude (${scopeLabel}).`,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function writeRuleFromClaude(sourcePath: string, targetPath: string, forceAlwaysOn = false): void {
  const raw = readText(sourcePath);
  const doc = parseMarkdown(raw);
  const nextData: Record<string, unknown> = {};
  const desc = oneLine(doc.data.description);
  if (desc) nextData.description = desc;
  const globs = forceAlwaysOn ? [] : convertRuleGlobs(doc.data.paths ?? doc.data.globs);
  if (globs.length) {
    nextData.trigger = 'glob';
    nextData.globs = globs.join(', ');
  } else {
    nextData.trigger = 'always_on';
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, serializeMarkdown('', nextData, doc.body.replace(/^\r?\n/, '')), 'utf8');
}

function copySkillDir(sourceDir: string, targetDir: string, targetName: string): void {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(sourceDir, targetDir, {
    recursive: true,
    dereference: true,
    filter: src => {
      const base = path.basename(src);
      return base !== '.git' && base !== '.DS_Store';
    },
  });
  const skillFile = path.join(targetDir, 'SKILL.md');
  if (!isFile(skillFile)) return;
  const raw = readText(skillFile);
  const doc = parseMarkdown(raw);
  const nextData: Record<string, unknown> = { ...doc.data };
  delete nextData['disable-model-invocation'];
  delete nextData['argument-hint'];
  nextData.name = targetName;
  const desc = oneLine(doc.data.description) || firstParagraph(doc.body) || `Imported skill ${targetName}.`;
  nextData.description = desc.slice(0, 1024);
  fs.writeFileSync(skillFile, serializeMarkdown('', nextData, doc.body), 'utf8');
}

export function writeSkillFromCommand(sourcePath: string, targetDir: string, targetName: string): void {
  const raw = readText(sourcePath);
  const doc = parseMarkdown(raw);
  const desc = (oneLine(doc.data.description) || firstParagraph(doc.body) || `Imported command ${targetName}.`).slice(0, 1024);
  const body = doc.body.replace(/\$ARGUMENTS\b/g, 'the argument the user gave').replace(/\$1\b/g, 'the argument the user gave');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'SKILL.md'), serializeMarkdown('', { name: targetName, description: desc }, body), 'utf8');
}

function writeAgentFromClaude(sourcePath: string, targetPath: string, targetName: string): void {
  const raw = readText(sourcePath);
  const doc = parseMarkdown(raw);
  const desc = oneLine(doc.data.description) || firstParagraph(doc.body) || `Imported agent ${targetName}.`;
  const { tools } = mapAgentTools(doc.data.tools);
  const nextData: Record<string, unknown> = {
    name: targetName,
    description: desc,
    subagent: true,
    mainAgent: false,
    tools,
  };
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, serializeMarkdown('', nextData, doc.body), 'utf8');
}

function mergeMcpServer(targetFile: string, name: string, serverConfig: Record<string, unknown>, overwrite: boolean): boolean {
  const doc = readJsonc(targetFile);
  const servers = isObject(doc.mcpServers) ? { ...doc.mcpServers } : {};
  if (name in servers && !overwrite) return false;
  servers[name] = serverConfig;
  const next = { ...doc, mcpServers: servers };
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return true;
}

export function buildAgyHookSpec(entries: ConvertedHookEntry[]): Record<string, unknown> {
  const spec: Record<string, unknown> = {};
  const flat = (event: 'SessionStart' | 'Stop') => {
    const list = entries.filter(e => e.event === event);
    if (!list.length) return;
    spec[event] = list.map(e => ({
      type: 'command',
      command: e.command,
      ...(e.timeout !== undefined ? { timeout: e.timeout } : {}),
    }));
  };
  const grouped = (event: 'PreToolUse' | 'PostToolUse') => {
    const list = entries.filter(e => e.event === event);
    if (!list.length) return;
    const byMatcher = new Map<string, ConvertedHookEntry[]>();
    for (const e of list) {
      const m = e.matcher || '*';
      const bucket = byMatcher.get(m) ?? [];
      bucket.push(e);
      byMatcher.set(m, bucket);
    }
    spec[event] = [...byMatcher.entries()].map(([matcher, handlers]) => ({
      matcher,
      hooks: handlers.map(h => ({
        type: 'command',
        command: h.command,
        ...(h.timeout !== undefined ? { timeout: h.timeout } : {}),
      })),
    }));
  };
  flat('SessionStart');
  grouped('PreToolUse');
  grouped('PostToolUse');
  flat('Stop');
  return spec;
}

function mergeHooks(targetFile: string, groupName: string, entries: ConvertedHookEntry[], overwrite: boolean): boolean {
  const doc = readJsonc(targetFile);
  if (groupName in doc && !overwrite) return false;
  const next = { ...doc, [groupName]: buildAgyHookSpec(entries) };
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return true;
}

export function sanitizeAuthor(raw: unknown): string | { name: string; url?: string } | undefined {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (!isObject(raw)) return undefined;
  const name = oneLine(raw.name);
  if (!name) return undefined;
  const url = typeof raw.url === 'string' && raw.url.startsWith('https://') ? raw.url.trim() : undefined;
  return url ? { name, url } : { name };
}

export function sanitizeHttpsUrl(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim().startsWith('https://') ? raw.trim() : undefined;
}

export function writePluginFromClaude(
  item: Pick<ClaudeItem, 'sourcePath' | 'targetPath' | 'targetName' | 'version' | 'workspacePath' | 'notes'>,
  homeDir: string,
): string[] {
  const srcDir = item.sourcePath;
  const destDir = item.targetPath;
  const notes: string[] = [...item.notes];

  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  // 1. plugin.json manifest
  const manifestPath = [path.join(srcDir, '.claude-plugin', 'plugin.json'), path.join(srcDir, 'plugin.json')].find(isFile);
  const srcManifest = manifestPath ? readJsonc(manifestPath) : {};
  const manifest: Record<string, unknown> = {
    name: item.targetName,
    version: item.version || oneLine(srcManifest.version) || '1.0.0',
  };
  const displayName = oneLine(srcManifest.displayName) || (oneLine(srcManifest.name) && oneLine(srcManifest.name) !== item.targetName ? oneLine(srcManifest.name) : '');
  if (displayName) manifest.displayName = displayName;
  const description = oneLine(srcManifest.description);
  if (description) manifest.description = description;
  const author = sanitizeAuthor(srcManifest.author);
  if (author) manifest.author = author;
  const homepage = sanitizeHttpsUrl(srcManifest.homepage);
  if (homepage) manifest.homepage = homepage;
  const repoUrl = sanitizeHttpsUrl(srcManifest.repository) ?? (isObject(srcManifest.repository) ? sanitizeHttpsUrl(srcManifest.repository.url) : undefined);
  if (repoUrl) manifest.repository = repoUrl;
  fs.writeFileSync(path.join(destDir, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // 2. Skills
  for (const skill of listSkillDirs(path.join(srcDir, 'skills'))) {
    const slug = toSkillSlug(skill.folder);
    copySkillDir(skill.dir, path.join(destDir, 'skills', slug), slug);
  }

  // 3. Commands -> Skills
  const commandsDir = path.join(srcDir, 'commands');
  for (const rel of listMarkdownRecursive(commandsDir)) {
    const slug = toSkillSlug(rel.replace(/\.md$/i, '').replace(/\//g, '-'));
    const targetSkillDir = path.join(destDir, 'skills', slug);
    if (!isFile(path.join(targetSkillDir, 'SKILL.md'))) {
      writeSkillFromCommand(path.join(commandsDir, rel), targetSkillDir, slug);
    }
  }

  // 4. Agents
  const agentsDir = path.join(srcDir, 'agents');
  for (const rel of listMarkdownRecursive(agentsDir)) {
    const srcAgent = path.join(agentsDir, rel);
    const doc = parseMarkdown(readText(srcAgent));
    const rawName = oneLine(doc.data.name) || rel.replace(/\.md$/i, '').replace(/\//g, '-');
    const agentName = toAssetName(rawName);
    writeAgentFromClaude(srcAgent, path.join(destDir, 'agents', `${agentName}.md`), agentName);
  }

  // 5. Rules
  const rulesDir = path.join(srcDir, 'rules');
  for (const rel of listMarkdownRecursive(rulesDir)) {
    const ruleName = toAssetName(rel.replace(/\.md$/i, '').replace(/\//g, '-'));
    writeRuleFromClaude(path.join(rulesDir, rel), path.join(destDir, 'rules', `${ruleName}.md`));
  }

  // 6. MCP servers
  const mcpRaw = readMcpServersFromPlugin(srcDir, srcManifest);
  const convertedServers: Record<string, unknown> = {};
  for (const [name, cfg] of Object.entries(mcpRaw)) {
    const conv = convertMcpServer(cfg, { isPlugin: true, homeDir, workspacePath: item.workspacePath, pluginRoot: destDir });
    if (conv.importable && conv.server) convertedServers[name] = conv.server;
  }
  if (Object.keys(convertedServers).length) {
    fs.writeFileSync(path.join(destDir, 'mcp_config.json'), JSON.stringify({ mcpServers: convertedServers }, null, 2) + '\n', 'utf8');
  }

  // 7. Hooks (+ helper scripts directory if hooks exist)
  const hooksFile = [path.join(srcDir, 'hooks', 'hooks.json'), path.join(srcDir, 'hooks.json')].find(isFile);
  if (hooksFile) {
    const parsed = parseClaudeHooks(readJsonc(hooksFile), './');
    if (parsed.entries.length) {
      fs.writeFileSync(path.join(destDir, 'hooks.json'), JSON.stringify({ [item.targetName]: buildAgyHookSpec(parsed.entries) }, null, 2) + '\n', 'utf8');
      const scriptsDir = path.join(srcDir, 'scripts');
      if (isDir(scriptsDir)) {
        fs.cpSync(scriptsDir, path.join(destDir, 'scripts'), {
          recursive: true,
          dereference: true,
          filter: src => !IGNORED_PLUGIN_ENTRIES.has(path.basename(src)),
        });
      }
    }
  }

  return notes;
}

/** Imports the selected Claude items into Antigravity. Source Claude files are never modified. */
export function importClaudeItems(items: ClaudeItem[], options: ImportOptions = {}, homeDir = defaultHome()): ImportReport {
  const overwrite = options.overwrite === true;
  const imported: ImportItemResult[] = [];
  const skipped: ImportItemResult[] = [];
  const failed: ImportItemResult[] = [];

  for (const item of items) {
    if (!item.importable) {
      skipped.push({ item, status: 'skipped', targetPath: item.targetPath, reason: item.notes.join(' ') || 'Not importable.', notes: item.notes });
      continue;
    }
    if (item.existsInAgy && !overwrite) {
      skipped.push({ item, status: 'skipped', targetPath: item.targetPath, reason: 'Already exists in Antigravity.', notes: item.notes });
      continue;
    }

    try {
      switch (item.kind) {
        case 'instructions': {
          fs.mkdirSync(path.dirname(item.targetPath), { recursive: true });
          if (path.basename(item.targetPath) === 'GEMINI.md') {
            fs.writeFileSync(item.targetPath, readText(item.sourcePath), 'utf8');
          } else {
            writeRuleFromClaude(item.sourcePath, item.targetPath, true);
          }
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          break;
        }
        case 'rule': {
          writeRuleFromClaude(item.sourcePath, item.targetPath);
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          break;
        }
        case 'skill': {
          copySkillDir(item.sourcePath, item.targetPath, item.targetName);
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          break;
        }
        case 'command': {
          writeSkillFromCommand(item.sourcePath, item.targetPath, item.targetName);
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          break;
        }
        case 'agent': {
          const pluginDir = path.dirname(path.dirname(item.targetPath));
          ensureClaudeImportPlugin(pluginDir, item.scopeLabel);
          writeAgentFromClaude(item.sourcePath, item.targetPath, item.targetName);
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          break;
        }
        case 'mcp': {
          if (!item.mcpConfig) throw new Error('Missing converted MCP server configuration.');
          if (item.scope === 'workspace') {
            ensureClaudeImportPlugin(path.dirname(item.targetPath), item.scopeLabel);
          }
          const written = mergeMcpServer(item.targetPath, item.targetName, item.mcpConfig, overwrite);
          if (!written) {
            skipped.push({ item, status: 'skipped', targetPath: item.targetPath, reason: 'Already exists in Antigravity.', notes: item.notes });
          } else {
            imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          }
          break;
        }
        case 'hook': {
          if (!item.hookEntries?.length || !item.hookGroupName) throw new Error('Missing converted hook entries.');
          const written = mergeHooks(item.targetPath, item.hookGroupName, item.hookEntries, overwrite);
          if (!written) {
            skipped.push({ item, status: 'skipped', targetPath: item.targetPath, reason: 'Already exists in Antigravity.', notes: item.notes });
          } else {
            imported.push({ item, status: 'imported', targetPath: item.targetPath, notes: item.notes });
          }
          break;
        }
        case 'plugin': {
          const notes = writePluginFromClaude(item, homeDir);
          imported.push({ item, status: 'imported', targetPath: item.targetPath, notes });
          break;
        }
      }
    } catch (err) {
      failed.push({ item, status: 'failed', targetPath: item.targetPath, reason: String((err as Error)?.message ?? err), notes: item.notes });
    }
  }

  return { imported, skipped, failed };
}

/** Formats a plain-text analysis & import report (never containing secret values). */
export function formatAnalysisSummary(analysis: ClaudeAnalysis): string {
  const lines: string[] = [];
  const counts = {
    workspace: analysis.items.filter(i => i.scope === 'workspace').length,
    global: analysis.items.filter(i => i.scope === 'global').length,
    marketplace: analysis.items.filter(i => i.scope === 'marketplace').length,
  };
  lines.push(`Claude Harness Analysis`);
  lines.push(`Workspaces: ${analysis.workspaces.length ? analysis.workspaces.map(w => `${w.name} (${w.path})`).join(', ') : '(none)'}`);
  lines.push(`Global: ${analysis.claudeDir}`);
  lines.push(`Marketplaces: ${analysis.marketplaces.length} known (${analysis.marketplaces.map(m => `${m.name}: ${m.installedCount} installed`).join(', ') || 'none'})`);
  lines.push(`Discovered: ${counts.workspace} workspace, ${counts.global} global, ${counts.marketplace} marketplace (${analysis.skipped.length} not importable)`);

  const groups = new Map<string, ClaudeItem[]>();
  for (const item of analysis.items) {
    const list = groups.get(item.scopeLabel) ?? [];
    list.push(item);
    groups.set(item.scopeLabel, list);
  }
  for (const [label, group] of groups) {
    lines.push('');
    lines.push(`[${label}] (${group.length})`);
    for (const item of group) {
      const status = item.existsInAgy ? 'exists' : 'new';
      const extra = item.pluginContents ? ` [${summarizePluginContents(item.pluginContents)}]` : '';
      lines.push(`  - (${item.kind}, ${status}) ${item.name}${extra} -> ${item.targetPath}`);
      for (const note of item.notes) lines.push(`      note: ${note}`);
    }
  }
  if (analysis.skipped.length) {
    lines.push('');
    lines.push(`[Skipped / Not Importable] (${analysis.skipped.length})`);
    for (const s of analysis.skipped) {
      lines.push(`  - (${s.scopeLabel} / ${s.kind}) ${s.name}: ${s.reason}`);
    }
  }
  return lines.join('\n');
}

export function formatImportReport(report: ImportReport): string {
  const lines: string[] = [];
  lines.push(`Import Result: ${report.imported.length} imported, ${report.skipped.length} skipped, ${report.failed.length} failed`);
  if (report.imported.length) {
    lines.push('');
    lines.push('Imported:');
    for (const r of report.imported) {
      lines.push(`  + [${r.item.scopeLabel}] ${r.item.kind} ${r.item.name} -> ${r.targetPath}`);
      for (const note of r.notes) lines.push(`      note: ${note}`);
    }
  }
  if (report.skipped.length) {
    lines.push('');
    lines.push('Skipped:');
    for (const r of report.skipped) {
      lines.push(`  - [${r.item.scopeLabel}] ${r.item.kind} ${r.item.name}: ${r.reason ?? ''}`);
    }
  }
  if (report.failed.length) {
    lines.push('');
    lines.push('Failed:');
    for (const r of report.failed) {
      lines.push(`  ! [${r.item.scopeLabel}] ${r.item.kind} ${r.item.name}: ${r.reason ?? ''}`);
    }
  }
  return lines.join('\n');
}
