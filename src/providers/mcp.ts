import * as fs from 'fs';
import * as path from 'path';
import { parse, ParseError } from 'jsonc-parser';
import type { Asset, HarnessScope } from '../harness';
import type { KindProvider } from './types';

const CONFIG = 'mcp_config.json';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The file a scope owns: the global mcp_config.json and each plugin's. The docs name no repo or built-in file. */
function configFile(scope: HarnessScope): string | undefined {
  if (scope.id === 'global' || scope.id.startsWith('plugin:')) return path.join(scope.root, CONFIG);
  return undefined;
}

/** The command with its args for a stdio server, the url for a Streamable HTTP one (`serverUrl` is the legacy key). */
function targetOf(server: unknown): string {
  if (!isObject(server)) return '';
  if (typeof server.command === 'string') {
    const args = Array.isArray(server.args) ? server.args.filter((a): a is string => typeof a === 'string') : [];
    return [server.command, ...args].join(' ');
  }
  if (typeof server.url === 'string') return server.url;
  if (typeof server.serverUrl === 'string') return server.serverUrl;
  return '';
}

export const mcpProvider: KindProvider = {
  kinds: ['mcp'],
  scan(scope: HarnessScope): Asset[] {
    const file = configFile(scope);
    if (!file) return [];
    let text: string;
    let mtime: number;
    try {
      text = fs.readFileSync(file, 'utf8');
      mtime = fs.statSync(file).mtimeMs;
    } catch {
      return [];
    }
    const errors: ParseError[] = [];
    const root: unknown = parse(text, errors, { allowTrailingComma: true });
    if (errors.length || !isObject(root) || !isObject(root.mcpServers)) return [];
    return Object.entries(root.mcpServers).map(([name, server]) => ({
      id: `${scope.id}|mcp:${name}`,
      scope: scope.id,
      kind: 'mcp' as const,
      name,
      description: targetOf(server),
      file,
      jsonPath: ['mcpServers', name],
      mtime,
    }));
  },
};
