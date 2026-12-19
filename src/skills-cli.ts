// The skills CLI (`npx skills`, github.com/vercel-labs/skills) as the harness runs it for Antigravity. `add` runs in a staging folder inside
// the target skills root, with real copies (`--copy`) and no prompts; the harness then copies each staged skill folder into place, so no
// link is ever made. Every run takes the folder it runs in and the environment, so a test can point it at a scratch home.
import { spawn } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { validateName } from './harness';

export interface CliRun {
  code: number | null;
  out: string;
}

export type CliRunner = (args: string[], cwd: string, env?: NodeJS.ProcessEnv) => Promise<CliRun>;

/** Runs `npx skills <args>` in `cwd`; the output is stdout and stderr together, without colour codes. */
export const runSkills: CliRunner = (args, cwd, env) =>
  new Promise(resolve => {
    const child = spawn('npx', ['--yes', 'skills', ...args], { cwd, env: { ...process.env, ...env, NO_COLOR: '1', CI: '1' }, shell: process.platform === 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const take = (b: Buffer) => (out += b.toString());
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', e => resolve({ code: null, out: e.message }));
    child.on('close', code => resolve({ code, out: out.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '') }));
  });

/** The arguments of `npx skills add`: a real copy, no prompts, and only the named skill when one is given. */
export const addArgs = (source: string, skill?: string): string[] => ['add', source, '--copy', '-y', ...(skill ? ['--skill', skill] : [])];

/** A staging folder beside the skills folder it stages for; the install removes it when it ends. */
export const stageDir = (root: string): string => path.join(root, `.skill-stage-${process.pid}-${Date.now()}`);

/** The last line of a CLI run's output: the reason a run stopped, when it stopped. */
export const lastLine = (out: string): string => out.trim().split(/\r?\n/).filter(Boolean).pop() ?? 'the skills CLI printed nothing';

/** A skill the CLI staged: its name, its folder, and where the CLI's lock file says it came from. */
export interface Staged {
  name: string;
  dir: string;
  source?: string;
  skillPath?: string;
}

function readStageLock(stage: string): Record<string, { source?: string; skillPath?: string }> {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(stage, 'skills-lock.json'), 'utf8')) as { skills?: Record<string, { source?: unknown; skillPath?: unknown }> };
    const out: Record<string, { source?: string; skillPath?: string }> = {};
    for (const [name, e] of Object.entries(data.skills ?? {}))
      out[name] = { source: typeof e?.source === 'string' ? e.source : undefined, skillPath: typeof e?.skillPath === 'string' ? e.skillPath : undefined };
    return out;
  } catch {
    return {};
  }
}

/**
 * The skills a staging folder holds, one per name, from the `skills` folders the CLI wrote. `.agents` is read first, so its copy wins over
 * the copies the CLI makes for other agents. A name that is not a valid skill name is dropped.
 */
export function findStaged(stage: string): Staged[] {
  const lock = readStageLock(stage);
  const found = new Map<string, Staged>();
  const walk = (dir: string, depth: number) => {
    if (depth > 6) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => Number(b.name === '.agents') - Number(a.name === '.agents') || a.name.localeCompare(b.name));
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const sub = path.join(dir, e.name);
      if (path.basename(dir) === 'skills' && fs.existsSync(path.join(sub, 'SKILL.md'))) {
        if (!validateName(e.name) && !found.has(e.name)) found.set(e.name, { name: e.name, dir: sub, source: lock[e.name]?.source, skillPath: lock[e.name]?.skillPath });
      } else walk(sub, depth + 1);
    }
  };
  walk(stage, 0);
  return [...found.values()];
}

/** A hash of a skill folder's files and their contents, so an unchanged copy is recognised without a network call. */
export function folderHash(dir: string): string {
  const hash = crypto.createHash('sha256');
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else {
        hash.update(`${r}\0`);
        hash.update(fs.readFileSync(path.join(dir, r)));
        hash.update('\0');
      }
    }
  };
  walk('');
  return hash.digest('hex');
}
