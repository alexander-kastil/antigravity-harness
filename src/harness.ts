import * as fs from 'fs';
import * as path from 'path';
import { isSeq, parse as parseYaml, parseDocument, stringify as stringifyYaml, YAMLSeq } from 'yaml';
import type { SkillOrigin } from './skill-lock';

export type Kind = 'instructions' | 'rule' | 'skill' | 'agent' | 'plugin' | 'hook' | 'mcp' | 'settings';

export interface KindInfo {
  kind: Kind;
  label: string;
  icon: string;
  creatable: boolean;
  markdown: boolean;
  fields: string[];
}

export const KINDS: KindInfo[] = [
  { kind: 'instructions', label: 'Instructions', icon: 'note', creatable: false, markdown: true, fields: [] },
  { kind: 'rule', label: 'Rules', icon: 'law', creatable: true, markdown: true, fields: ['trigger', 'description', 'globs'] },
  { kind: 'skill', label: 'Skills', icon: 'mortar-board', creatable: true, markdown: true, fields: ['name', 'description'] },
  { kind: 'agent', label: 'Agents', icon: 'hubot', creatable: false, markdown: true, fields: ['name', 'description'] },
  { kind: 'plugin', label: 'Plugins', icon: 'extensions', creatable: false, markdown: false, fields: [] },
  { kind: 'hook', label: 'Hooks', icon: 'zap', creatable: false, markdown: false, fields: [] },
  { kind: 'mcp', label: 'MCP Servers', icon: 'server', creatable: false, markdown: false, fields: [] },
  { kind: 'settings', label: 'Settings', icon: 'settings-gear', creatable: false, markdown: false, fields: [] },
];

export const kindInfo = (kind: Kind): KindInfo => KINDS.find(k => k.kind === kind)!;

export interface HarnessScope {
  /** 'global' | 'repo' | 'builtin' | `plugin:${name}` */
  id: string;
  label: string;
  /** ~/.gemini/config, <workspace>/.agents, ~/.gemini/antigravity/builtin, or the plugin's folder. */
  root: string;
  /** The workspace folder, repo scope only. */
  workspace?: string;
  readOnly: boolean;
}

export interface Asset {
  id: string;
  scope: string;
  kind: Kind;
  name: string;
  description: string;
  file: string;
  dir?: string;
  files?: string[];
  enabled?: boolean;
  jsonPath?: (string | number)[];
  mtime: number;
  version?: string;
  meta?: AssetMeta;
  /** A skill's Agent Skills spec problems in its frontmatter. */
  spec?: string[];
  /** A global skill installed from a distributor: its entry in the skills CLI's lock file. */
  origin?: SkillOrigin;
  /** Lines of the file body. */
  lines?: number;
  /** Names the body mentions as code spans or slash commands, and the agents and skills its frontmatter names. */
  refs?: string[];
}

/** Frontmatter facts the type pages filter on. */
export interface AssetMeta {
  trigger?: string;
  globs?: string[];
  tools?: string[];
  model?: string;
  color?: string;
}

export interface Category extends KindInfo {
  items: Asset[];
}

export interface ScopeView {
  id: string;
  label: string;
  path: string;
  local?: boolean;
  lastUsed?: number;
  categories: Category[];
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;
const NAME = /^[a-z0-9][a-z0-9._-]*$/;

export interface MarkdownDoc {
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
}

export function splitFrontmatter(text: string): { yaml: string | undefined; body: string } {
  const m = FRONTMATTER.exec(text);
  return m ? { yaml: m[1], body: text.slice(m[0].length) } : { yaml: undefined, body: text };
}

export function parseMarkdown(text: string): MarkdownDoc {
  const { yaml, body } = splitFrontmatter(text);
  let data: Record<string, unknown> = {};
  if (yaml !== undefined) {
    try {
      const parsed = parseYaml(yaml);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {
      data = lenientYaml(yaml);
    }
  }
  return { data, body, hasFrontmatter: yaml !== undefined };
}

function lenientYaml(yaml: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  let key: string | undefined;
  for (const line of yaml.split(/\r?\n/)) {
    const top = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (top) {
      key = top[1];
      data[key] = /^[|>][-+]?$/.test(top[2].trim()) ? '' : top[2].trim();
      continue;
    }
    if (!key) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      const current = data[key];
      data[key] = [...(Array.isArray(current) ? current : []), item[1].trim()];
    } else if (line.trim()) {
      data[key] = `${data[key] ?? ''} ${line.trim()}`.trim();
    }
  }
  return data;
}

export function readMarkdown(file: string): MarkdownDoc {
  return parseMarkdown(readText(file));
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

export function serializeMarkdown(original: string, data: Record<string, unknown>, body: string): string {
  const eol = eolOf(original);
  const { yaml } = splitFrontmatter(original);
  const normalizedBody = body.replace(/\r\n/g, '\n');
  let out: string;
  if (yaml === undefined && Object.keys(data).length === 0) {
    out = normalizedBody;
  } else if (yaml !== undefined && JSON.stringify(parseMarkdown(original).data) === JSON.stringify(data)) {
    out = `---\n${yaml.replace(/\r\n/g, '\n')}\n---\n${normalizedBody}`;
  } else {
    const doc = parseDocument(yaml ?? '');
    let front = '';
    if (Object.keys(data).length && doc.errors.length) {
      front = stringifyYaml(data, { lineWidth: 0 }).replace(/\n$/, '');
    } else if (Object.keys(data).length) {
      const current = (doc.toJS() ?? {}) as Record<string, unknown>;
      for (const key of Object.keys(current)) if (!(key in data)) doc.delete(key);
      for (const [key, value] of Object.entries(data)) {
        if (JSON.stringify(current[key]) !== JSON.stringify(value)) doc.set(key, value);
      }
      front = doc.toString({ lineWidth: 0 }).replace(/\n$/, '');
    }
    out = `---\n${front}${front ? '\n' : ''}---\n${normalizedBody}`;
  }
  return eol === '\n' ? out : out.replace(/\n/g, eol);
}

export function setFrontmatterList(text: string, key: string, items: string[]): string {
  const m = FRONTMATTER.exec(text);
  if (!m) return text;
  const eol = eolOf(text);
  const doc = parseDocument(m[1].replace(/\r\n/g, '\n'));
  const node = doc.get(key, true);
  if (isSeq(node)) {
    const seq = doc.createNode(items) as YAMLSeq;
    seq.flow = node.flow;
    doc.set(key, seq);
  } else doc.set(key, items.join(', '));
  const front = `---\n${doc.toString({ lineWidth: 0 })}---\n`;
  return (eol === '\n' ? front : front.replace(/\n/g, eol)) + text.slice(m[0].length);
}

export function writeMarkdown(file: string, data: Record<string, unknown>, body: string): void {
  const original = fs.existsSync(file) ? readText(file) : '';
  fs.writeFileSync(file, serializeMarkdown(original, data, body), 'utf8');
}

export function readText(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

export function writeText(file: string, text: string): void {
  const original = fs.existsSync(file) ? readText(file) : '';
  const eol = eolOf(original);
  const normalized = text.replace(/\r\n/g, '\n');
  fs.writeFileSync(file, eol === '\n' ? normalized : normalized.replace(/\n/g, eol), 'utf8');
}

export function validateName(name: string): string | undefined {
  return NAME.test(name) ? undefined : 'Lowercase letters, digits, dots, dashes and underscores; starts with a letter or digit.';
}

export type FieldType = 'string' | 'text' | 'boolean' | 'number' | 'list' | 'yaml';

export interface Field {
  key: string;
  type: FieldType;
  value: string | boolean;
}

export function toFields(data: Record<string, unknown>): Field[] {
  return Object.entries(data).map(([key, value]) => {
    if (typeof value === 'boolean') return { key, type: 'boolean', value };
    if (typeof value === 'number') return { key, type: 'number', value: String(value) };
    if (typeof value === 'string') return { key, type: key === 'description' || value.includes('\n') ? 'text' : 'string', value };
    if (Array.isArray(value) && value.every(v => typeof v !== 'object' || v === null)) return { key, type: 'list', value: value.join(', ') };
    if (value === null || value === undefined) return { key, type: 'string', value: '' };
    return { key, type: 'yaml', value: stringifyYaml(value).replace(/\n$/, '') };
  });
}

export function fromFields(fields: Field[]): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    const key = f.key.trim();
    if (!key) continue;
    switch (f.type) {
      case 'boolean':
        data[key] = f.value === true;
        break;
      case 'number':
        data[key] = Number(f.value);
        break;
      case 'list':
        data[key] = String(f.value).split(/[,\n]/).map(s => s.trim()).filter(Boolean);
        break;
      case 'yaml':
        data[key] = parseYaml(String(f.value));
        break;
      default:
        data[key] = String(f.value);
    }
  }
  return data;
}
