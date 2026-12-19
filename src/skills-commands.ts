// Adds a skill from a skills.sh or GitHub address, and updates the skills that came from one, into the Antigravity skills folder the user
// picks: the global one (~/.gemini/config/skills) or a repo's (<repo>/.agents/skills). The skills CLI stages real copies in a folder beside
// the target; each staged skill folder is copied into place and its source recorded. Nothing is ever linked.
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { agyConfigDir } from './agy-paths';
import { validateName } from './harness';
import { originsOf, recordOrigin } from './skill-lock';
import { Staged, addArgs, findStaged, folderHash, lastLine, runSkills, stageDir } from './skills-cli';

interface Target {
  label: string;
  /** The folder whose `skills` folder receives the skill: ~/.gemini/config, or a repo's .agents. */
  root: string;
}

/** The folders a skill can go into: the global one, then each workspace folder's .agents. */
function targets(): Target[] {
  return [
    { label: `Global: ${path.join(agyConfigDir(), 'skills')}`, root: agyConfigDir() },
    ...(vscode.workspace.workspaceFolders ?? []).map(f => ({ label: `Repo: ${path.join(f.uri.fsPath, '.agents', 'skills')}`, root: path.join(f.uri.fsPath, '.agents') })),
  ];
}

async function pickTarget(): Promise<Target | undefined> {
  const picked = await vscode.window.showQuickPick(
    targets().map(target => ({ label: target.label, target })),
    { placeHolder: 'Install the skill into' },
  );
  return picked?.target;
}

/** The `owner/repo` an address names, for a record whose CLI lock did not say; skills.sh and github.com prefixes are dropped. */
const sourceOf = (address: string): string =>
  address
    .trim()
    .replace(/[?#].*$/, '')
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.)?(skills\.sh|github\.com)\//i, '')
    .split('/')
    .slice(0, 2)
    .join('/')
    .replace(/\.git$/i, '');

/** Copies a staged skill folder into the target's skills folder, replacing what is there, and records where it came from. */
function place(target: Target, s: Staged, address: string): string {
  const dest = path.join(target.root, 'skills', s.name);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(s.dir, dest, { recursive: true, dereference: true });
  const source = s.source ?? sourceOf(address);
  recordOrigin(target.root, s.name, { source, sourceType: 'github', url: `https://github.com/${source}.git`, path: s.skillPath ?? '', hash: folderHash(dest) });
  return dest;
}

/** Adds the skills at an address into the chosen folder. A skill already there is left as it is; updating is what replaces one. */
export async function addSkillFromUrl(address?: string): Promise<void> {
  // The address comes from the Browse page's Install; without one the input box asks for it.
  if (address === undefined) {
    address = (
      await vscode.window.showInputBox({
        title: 'Add a skill',
        prompt: 'A skills.sh or GitHub address of a skill or a repository of skills',
        placeHolder: 'skills.sh/owner/repo/skill',
        validateInput: v => (v.trim() ? undefined : 'Enter an address.'),
      })
    );
  }
  address = address?.trim();
  if (!address) return;
  const target = await pickTarget();
  if (!target) return;
  const stage = stageDir(target.root);
  fs.mkdirSync(stage, { recursive: true });
  try {
    const run = await runSkills(addArgs(address), stage);
    const staged = findStaged(stage).filter(s => !validateName(s.name));
    if (!staged.length) {
      void vscode.window.showErrorMessage(`No skill was installed from ${address}: ${lastLine(run.out)}`);
      return;
    }
    const added: string[] = [];
    const present: string[] = [];
    for (const s of staged) {
      if (fs.existsSync(path.join(target.root, 'skills', s.name, 'SKILL.md'))) {
        present.push(s.name);
        continue;
      }
      place(target, s, address);
      added.push(s.name);
    }
    const parts = [added.length ? `Added ${added.join(', ')} to ${path.join(target.root, 'skills')}.` : '', present.length ? `Already there, left as it is: ${present.join(', ')}.` : ''];
    void vscode.window.showInformationMessage(parts.filter(Boolean).join(' '));
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/**
 * Updates the skills of the chosen folder that came from a source: each is installed again from its source into a staging folder, and
 * replaced only when its folder differs from the copy on disk. A skill whose source cannot be reached is reported, not touched.
 */
export async function updateSkills(): Promise<void> {
  const target = await pickTarget();
  if (!target) return;
  const origins = originsOf(target.root);
  const names = [...origins.keys()].filter(n => !validateName(n) && fs.existsSync(path.join(target.root, 'skills', n, 'SKILL.md')));
  if (!names.length) {
    void vscode.window.showInformationMessage(`No skill in ${path.join(target.root, 'skills')} came from a source.`);
    return;
  }
  const updated: string[] = [];
  const current: string[] = [];
  const failed: string[] = [];
  for (const name of names) {
    const origin = origins.get(name)!;
    const stage = stageDir(target.root);
    fs.mkdirSync(stage, { recursive: true });
    try {
      const run = await runSkills(addArgs(origin.source, name), stage);
      const s = findStaged(stage).find(x => x.name === name);
      if (!s) {
        failed.push(`${name} (${lastLine(run.out)})`);
        continue;
      }
      if (folderHash(s.dir) === folderHash(path.join(target.root, 'skills', name))) current.push(name);
      else {
        place(target, s, origin.source);
        updated.push(name);
      }
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  const parts = [
    updated.length ? `Updated ${updated.join(', ')}.` : '',
    current.length ? `Already current: ${current.join(', ')}.` : '',
    failed.length ? `Not updated: ${failed.join('; ')}.` : '',
  ];
  const message = parts.filter(Boolean).join(' ');
  if (failed.length) void vscode.window.showWarningMessage(message);
  else void vscode.window.showInformationMessage(message);
}
