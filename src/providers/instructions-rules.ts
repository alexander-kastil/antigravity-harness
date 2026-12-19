import * as fs from 'fs';
import * as path from 'path';
import { readMarkdown, validateName, writeText, type Asset, type AssetMeta, type HarnessScope, type Kind } from '../harness';
import type { KindProvider } from './types';

/** Directory-based instruction files the docs name (rules.md, plugins.md). */
const INSTRUCTION_FILES = ['GEMINI.md', 'AGENTS.md'];

/** The front matter a new rule starts with: the three rule fields the panel shows (KINDS). The docs give no template. */
const RULE_TEMPLATE = '---\ndescription: ""\ntrigger: ""\nglobs: ""\n---\n';

const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

const listOf = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map(s => s.trim()).filter(Boolean);
  return [];
};

const isPlugin = (scope: HarnessScope): boolean => scope.id.startsWith('plugin:');

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const mtimeOf = (file: string): number => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

const lineCount = (body: string): number => {
  const text = body.trim();
  return text ? text.split(/\r?\n/).length : 0;
};

function metaOf(data: Record<string, unknown>): AssetMeta | undefined {
  const trigger = typeof data.trigger === 'string' && data.trigger.trim() ? data.trigger.trim() : undefined;
  const globs = listOf(data.globs);
  const meta: AssetMeta = {};
  if (trigger) meta.trigger = trigger;
  if (globs.length) meta.globs = globs;
  return Object.keys(meta).length ? meta : undefined;
}

function assetOf(scope: HarnessScope, kind: Kind, name: string, file: string): Asset | undefined {
  try {
    const { data, body } = readMarkdown(file);
    return {
      id: `${scope.id}|${kind}:${name}`,
      scope: scope.id,
      kind,
      name,
      description: oneLine(data.description ?? data.summary),
      file,
      mtime: mtimeOf(file),
      meta: metaOf(data),
      lines: lineCount(body),
    };
  } catch {
    return undefined;
  }
}

/** Repo: the workspace's GEMINI.md and AGENTS.md. Plugin: rules/GEMINI.md and rules/AGENTS.md. Global and builtin: none named by the docs. */
function instructionFiles(scope: HarnessScope): string[] {
  if (scope.workspace) return INSTRUCTION_FILES.map(f => path.join(scope.workspace!, f));
  if (isPlugin(scope)) return INSTRUCTION_FILES.map(f => path.join(scope.root, 'rules', f));
  return [];
}

const rulesDir = (scope: HarnessScope): string => path.join(scope.root, 'rules');

/** Every rules/*.md file of the scope. A plugin's instruction file under rules/ is listed as an instruction only. */
function ruleNames(scope: HarnessScope): string[] {
  const dir = rulesDir(scope);
  if (!fs.existsSync(dir)) return [];
  const instructions = INSTRUCTION_FILES.map(f => f.toLowerCase());
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && /\.md$/i.test(e.name))
    .filter(e => !(isPlugin(scope) && instructions.includes(e.name.toLowerCase())))
    .map(e => e.name)
    .sort((a, b) => a.localeCompare(b));
}

export const rulesProvider: KindProvider = {
  kinds: ['instructions', 'rule'],

  scan(scope: HarnessScope): Asset[] {
    const out: Asset[] = [];
    try {
      for (const file of instructionFiles(scope)) {
        if (!isFile(file)) continue;
        const asset = assetOf(scope, 'instructions', path.basename(file), file);
        if (asset) out.push(asset);
      }
    } catch {
      // An unreadable instruction folder leaves the scope with its rules only.
    }
    try {
      for (const fileName of ruleNames(scope)) {
        const file = path.join(rulesDir(scope), fileName);
        const asset = assetOf(scope, 'rule', fileName.replace(/\.md$/i, ''), file);
        if (asset) out.push(asset);
      }
    } catch {
      // An unreadable rules folder leaves the scope with its instructions only.
    }
    return out;
  },

  create(scope: HarnessScope, kind: Kind, name: string): string {
    if (kind !== 'rule') throw new Error(`Kind ${kind} cannot be created here.`);
    const problem = validateName(name);
    if (problem) throw new Error(problem);
    const dir = rulesDir(scope);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.md`);
    if (fs.existsSync(file)) throw new Error(`${file} already exists.`);
    writeText(file, RULE_TEMPLATE);
    return file;
  },
};
