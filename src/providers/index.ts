import * as path from 'path';
import * as vscode from 'vscode';
import { agyBuiltinDir, agyConfigDir } from '../agy-paths';
import { Asset, Category, HarnessScope, KINDS, ScopeView } from '../harness';
import { hooksProvider } from './hooks';
import { mcpProvider } from './mcp';
import { pluginScopes, pluginsProvider } from './plugins';
import { rulesProvider } from './instructions-rules';
import { settingsProvider } from './settings';
import { skillsProvider } from './skills';
import type { KindProvider } from './types';

export const PROVIDERS: KindProvider[] = [rulesProvider, skillsProvider, pluginsProvider, hooksProvider, mcpProvider, settingsProvider];

/** The scopes the harness shows: global, one repo per workspace folder, the built-in folder, then each plugin. */
export function scopes(): HarnessScope[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return [
    { id: 'global', label: 'Global', root: agyConfigDir(), readOnly: false },
    ...folders.map(folder => ({ id: 'repo', label: folder.name, root: path.join(folder.uri.fsPath, '.agents'), workspace: folder.uri.fsPath, readOnly: false })),
    { id: 'builtin', label: 'Built-in', root: agyBuiltinDir(), readOnly: true },
    ...pluginScopes(folders.map(folder => folder.uri.fsPath)),
  ];
}

/** Every item of every scope, from all providers. */
export function scanAll(): { scope: HarnessScope; assets: Asset[] }[] {
  return scopes().map(scope => ({ scope, assets: PROVIDERS.flatMap(p => p.scan(scope)) }));
}

/** The views the panel and the tree show: one per scope, its kinds in the order of the standard, empty kinds included. */
export function scanScopes(): ScopeView[] {
  return scanAll().map(({ scope, assets }) => ({
    id: scope.id,
    label: scope.label,
    path: scope.root,
    categories: KINDS.map(info => ({ ...info, items: assets.filter(a => a.kind === info.kind) }) as Category),
  }));
}

/** One item by its id, in any scope. */
export function findAsset(id: string): Asset | undefined {
  for (const { assets } of scanAll()) {
    const hit = assets.find(a => a.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** The scope an item belongs to. */
export function scopeOf(asset: Pick<Asset, 'scope'>): HarnessScope | undefined {
  return scopes().find(s => s.id === asset.scope);
}
