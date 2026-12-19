import * as fs from 'fs';
import * as path from 'path';
import { Asset, HarnessScope, Kind, readMarkdown, validateName, writeMarkdown } from '../harness';
import { SkillOrigin, originsOf } from '../skill-lock';
import { specIssues } from '../skill-spec';
import type { KindProvider } from './types';

/** The scopes whose skills came from the user's own installs and can carry a recorded origin. */
const OWNED = new Set(['global', 'repo']);

const mtimeOf = (file: string): number => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

/** Every file under a skill's folder, as paths relative to it with forward slashes. */
function listSkillFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listSkillFiles(dir, r));
    else out.push(r);
  }
  return out;
}

/** One skill folder as an item; undefined when its SKILL.md cannot be read. */
function skillAsset(scope: HarnessScope, folder: string, dir: string, origins: Map<string, SkillOrigin>): Asset | undefined {
  const file = path.join(dir, 'SKILL.md');
  let doc: ReturnType<typeof readMarkdown>;
  try {
    doc = readMarkdown(file);
  } catch {
    return undefined;
  }
  const data = doc.data;
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : folder;
  const description = typeof data.description === 'string' ? data.description.replace(/\s+/g, ' ').trim() : '';
  return {
    id: `${scope.id}|skill:${folder}`,
    scope: scope.id,
    kind: 'skill',
    name,
    description,
    file,
    dir,
    files: listSkillFiles(dir),
    mtime: mtimeOf(file),
    lines: doc.body.split(/\r?\n/).length,
    spec: specIssues(folder, data).map(i => i.message),
    origin: OWNED.has(scope.id) ? origins.get(folder) : undefined,
  };
}

/** Skills, one folder each: `<scope root>/skills/<name>/SKILL.md`. Never throws; a scope without a skills folder has none. */
export const skillsProvider: KindProvider = {
  kinds: ['skill'],
  scan(scope: HarnessScope): Asset[] {
    try {
      const root = path.join(scope.root, 'skills');
      if (!fs.existsSync(root)) return [];
      const origins = OWNED.has(scope.id) ? originsOf(scope.root) : new Map<string, SkillOrigin>();
      const out: Asset[] = [];
      for (const entry of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const dir = path.join(root, entry.name);
        if (!isDir(dir) || !fs.existsSync(path.join(dir, 'SKILL.md'))) continue;
        const asset = skillAsset(scope, entry.name, dir, origins);
        if (asset) out.push(asset);
      }
      return out;
    } catch {
      return [];
    }
  },
  create(scope: HarnessScope, kind: Kind, name: string): string {
    if (kind !== 'skill') throw new Error(`This provider creates skills, not ${kind}.`);
    if (scope.readOnly) throw new Error(`${scope.label} is read only.`);
    const bad = validateName(name);
    if (bad) throw new Error(bad);
    const dir = path.join(scope.root, 'skills', name);
    const file = path.join(dir, 'SKILL.md');
    if (fs.existsSync(file)) throw new Error(`${file} already exists.`);
    fs.mkdirSync(dir, { recursive: true });
    writeMarkdown(file, { name, description: 'Describe when the agent should use this skill.' }, `# ${name}\n`);
    return file;
  },
};
