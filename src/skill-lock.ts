// Where each skill came from: the extension's own record, `.skill-sources.json` beside the skills folder it describes (~/.gemini/config
// for the global skills, a repo's .agents for its own). Skills the skills CLI installed (`npx skills add -g`) are known from the CLI's lock
// file, ~/.agents/.skill-lock.json, and a repo's skills-lock.json. Both CLI locks are only ever read here, never written.
import * as fs from 'fs';
import * as path from 'path';
import { home } from './agy-paths';

/** Where a skill came from. */
export interface SkillOrigin {
  /** `owner/repo`. */
  source: string;
  sourceType: string;
  /** The repository's clone URL. */
  url: string;
  /** The SKILL.md inside the repo, such as `skills/marketing-psychology/SKILL.md`. */
  path: string;
  /** A hash of the skill's folder when it was installed (the CLI's own hash for a skill it recorded): what a newer version is compared against. */
  hash: string;
  ref?: string;
  installedAt?: string;
  updatedAt?: string;
  /** Set when the skills CLI recorded it: its global lock or the repo's skills-lock.json. */
  lock?: 'global' | 'project';
}

type Entry = Record<string, unknown> & { source?: string; sourceType?: string; sourceUrl?: string; skillPath?: string; skillFolderHash?: string; computedHash?: string; ref?: string; installedAt?: string; updatedAt?: string };

interface Record_ {
  version: number;
  skills: Record<string, Entry>;
  [key: string]: unknown;
}

const VERSION = 1;

/** The extension's record beside a skills folder's root: `root` is ~/.gemini/config or a repo's .agents. */
export const recordFile = (root: string): string => path.join(root, '.skill-sources.json');

/** The skills CLI's global lock file, under the home folder. Read only. */
export const cliLockFile = (): string => path.join(home(), '.agents', '.skill-lock.json');

function read(file: string): Record_ | undefined {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record_;
    return data && typeof data === 'object' && data.skills && typeof data.skills === 'object' ? data : undefined;
  } catch {
    return undefined;
  }
}

/** A repo's own lock file, `skills-lock.json` at the repo root (`npx skills add` without -g): it holds a hash of the files (`computedHash`). */
export const projectLockFile = (root: string): string => path.join(path.dirname(root), 'skills-lock.json');

const originOf = (e: Entry): SkillOrigin | undefined =>
  typeof e.source === 'string' && typeof e.skillPath === 'string' && (typeof e.skillFolderHash === 'string' || typeof e.computedHash === 'string')
    ? {
        source: e.source,
        sourceType: String(e.sourceType ?? 'github'),
        url: typeof e.sourceUrl === 'string' ? e.sourceUrl : `https://github.com/${e.source}.git`,
        path: e.skillPath,
        hash: (e.skillFolderHash ?? e.computedHash) as string,
        ref: typeof e.ref === 'string' ? e.ref : undefined,
        installedAt: e.installedAt,
        updatedAt: e.updatedAt,
      }
    : undefined;

let cache: { key: string; origins: Map<string, SkillOrigin> } | undefined;

const mtime = (file: string) => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

/** Every skill with a known source, by name: the extension's record first, then what the skills CLI recorded (its global lock, and a repo's skills-lock.json). */
export function originsOf(root: string): Map<string, SkillOrigin> {
  const own = recordFile(root);
  const cli = cliLockFile();
  const project = projectLockFile(root);
  const key = `${own}:${mtime(own)}:${cli}:${mtime(cli)}:${project}:${mtime(project)}`;
  if (cache?.key === key) return cache.origins;
  const origins = new Map<string, SkillOrigin>();
  for (const [file, lock] of [[project, 'project'], [cli, 'global'], [own, undefined]] as const)
    for (const [name, e] of Object.entries(read(file)?.skills ?? {})) {
      const origin = originOf(e);
      if (origin) origins.set(name, lock ? { ...origin, lock } : origin);
    }
  cache = { key, origins };
  return origins;
}

/** Drops one skill's entry from the extension's record (the skills CLI's locks are never touched). */
export function forgetOrigin(root: string, name: string): void {
  const file = recordFile(root);
  const data = read(file);
  if (!data || !(name in data.skills)) return;
  delete data.skills[name];
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(temp, file);
  cache = undefined;
}

/** Adds or updates one skill's entry in the extension's record, keeping every other entry. */
export function recordOrigin(root: string, name: string, origin: Omit<SkillOrigin, 'installedAt' | 'updatedAt'>, now = new Date()): void {
  const file = recordFile(root);
  const data: Record_ = read(file) ?? { version: VERSION, skills: {} };
  const stamp = now.toISOString();
  // Installed time survives an update; a skill first seen through the CLI's lock keeps the CLI's.
  const before = data.skills[name] ?? ({ installedAt: originsOf(root).get(name)?.installedAt } as Entry);
  data.skills[name] = {
    ...before,
    source: origin.source,
    sourceType: origin.sourceType,
    sourceUrl: origin.url,
    skillPath: origin.path,
    skillFolderHash: origin.hash,
    ...(origin.ref ? { ref: origin.ref } : {}),
    installedAt: before.installedAt ?? stamp,
    updatedAt: stamp,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(temp, file);
  cache = undefined;
}
