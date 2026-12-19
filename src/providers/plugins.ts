import * as fs from 'fs';
import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import { agyBuiltinDir, agyConfigDir } from '../agy-paths';
import { Asset, HarnessScope, parseMarkdown, readText } from '../harness';
import type { KindProvider } from './types';

/** The manifest names agy accepts for a native plugin folder (docs/plugins.md). A folder without one is not a plugin. */
const MANIFESTS = ['plugin.json', path.join('.antigravity-plugin', 'plugin.json'), path.join('.gemini-plugin', 'plugin.json')];

const PLUGIN_SCOPE = 'plugin:';

/** Plugins are the subfolders of <root>/plugins/ that carry a manifest. */
function pluginFolders(base: string): string[] {
  return subdirs(path.join(base, 'plugins')).filter(dir => manifestOf(dir) !== undefined);
}

function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory())
      .map(e => path.join(dir, e.name))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function manifestOf(dir: string): string | undefined {
  return MANIFESTS.map(m => path.join(dir, m)).find(file => isFile(file));
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function mtimeOf(file: string): number {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

/** A JSON or JSONC file (comments and trailing commas allowed); {} when it is missing or not an object. */
function readJsonc(file: string): Record<string, unknown> {
  try {
    const data = parseJsonc(readText(file), [], { allowTrailingComma: true });
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The `plugins` map of config.json, keyed by plugin folder name. */
function configPlugins(): Record<string, unknown> {
  const plugins = readJsonc(path.join(agyConfigDir(), 'config.json')).plugins;
  return plugins && typeof plugins === 'object' && !Array.isArray(plugins) ? (plugins as Record<string, unknown>) : {};
}

/**
 * One scope per plugin folder: the built-in plugins, the user's plugins under the config folder, and the plugins
 * of each workspace's .agents folder. A name that is already taken keeps its first scope.
 */
export function pluginScopes(workspaces: string[] = []): HarnessScope[] {
  const sources = [
    { base: agyBuiltinDir(), readOnly: true },
    { base: agyConfigDir(), readOnly: false },
    ...workspaces.map(ws => ({ base: path.join(ws, '.agents'), readOnly: false })),
  ];
  const seen = new Set<string>();
  const scopes: HarnessScope[] = [];
  for (const source of sources) {
    for (const dir of pluginFolders(source.base)) {
      const name = path.basename(dir);
      if (seen.has(name)) continue;
      seen.add(name);
      scopes.push({ id: `${PLUGIN_SCOPE}${name}`, label: name, root: dir, readOnly: source.readOnly });
    }
  }
  return scopes;
}

/** A plugin of a non-plugin scope: enabled from its config.json entry, else from its manifest's `disabled` flag. */
function pluginAsset(scope: HarnessScope, dir: string, entries: Record<string, unknown>): Asset {
  const file = manifestOf(dir)!;
  const manifest = readJsonc(file);
  const name = path.basename(dir);
  const entry = entries[name];
  const configured = entry && typeof entry === 'object' ? (entry as { enabled?: unknown }).enabled : undefined;
  return {
    id: `${scope.id}|plugin|${dir}`,
    scope: scope.id,
    kind: 'plugin',
    name: str(manifest.name) || name,
    description: str(manifest.description),
    file,
    dir,
    enabled: typeof configured === 'boolean' ? configured : manifest.disabled !== true,
    mtime: mtimeOf(file),
  };
}

/** An agent of a plugin scope: agents/<agent>.md, named by its front matter or by the file name. */
function agentAsset(scope: HarnessScope, file: string): Asset {
  const doc = parseMarkdown(readText(file));
  return {
    id: `${scope.id}|agent|${file}`,
    scope: scope.id,
    kind: 'agent',
    name: str(doc.data.name) || path.basename(file, '.md'),
    description: str(doc.data.description),
    file,
    mtime: mtimeOf(file),
  };
}

export const pluginsProvider: KindProvider = {
  kinds: ['plugin', 'agent'],
  scan(scope: HarnessScope): Asset[] {
    try {
      if (scope.id.startsWith(PLUGIN_SCOPE)) {
        return listMarkdown(path.join(scope.root, 'agents')).flatMap(file => {
          try {
            return [agentAsset(scope, file)];
          } catch {
            return [];
          }
        });
      }
      const entries = configPlugins();
      return pluginFolders(scope.root).flatMap(dir => {
        try {
          return [pluginAsset(scope, dir, entries)];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  },
};

function listMarkdown(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.endsWith('.md'))
      .map(e => path.join(dir, e.name))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}
