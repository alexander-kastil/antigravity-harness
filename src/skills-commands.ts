// Adds a skill from a skills.sh or GitHub address, and updates the skills that came from one, into the Antigravity skills folder the user
// picks: the global one (~/.gemini/config/skills) or a repo's (<repo>/.agents/skills). The skills CLI stages real copies in a folder beside
// the target; each staged skill folder is copied into place and its source recorded. Nothing is ever linked.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { agyConfigDir } from './agy-paths';
import { validateName } from './harness';
import { originsOf, recordOrigin } from './skill-lock';
import {
  PrivateMarketplace,
  SkillSecurityReview,
  discoverPrivateMarketplaces,
  ensurePrivateMarketplacePlugin,
  formatSecurityReview,
  inspectPrivateMarketplace,
  reviewSkillSecurity,
} from './skill-security';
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

let reviewChannel: vscode.OutputChannel | undefined;

function getReviewChannel(): vscode.OutputChannel {
  if (!reviewChannel) reviewChannel = vscode.window.createOutputChannel('Antigravity Harness: Skill Security Review');
  return reviewChannel;
}

async function pickMarketplaceDestination(staged: Staged[]): Promise<{ label: string; skillsDir: string; originRoot?: string } | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const destPick = await vscode.window.showQuickPick(
    [
      ...(folders.length
        ? [{ label: '$(repo) Repository', description: folders.length === 1 ? path.join(folders[0].uri.fsPath, '.agents', 'skills') : `${folders.length} workspace folders`, kindId: 'repo' as const }]
        : []),
      { label: '$(globe) User Global', description: path.join(agyConfigDir(), 'skills'), kindId: 'global' as const },
      { label: '$(package) Specific Private Marketplace', description: 'Install into a local private marketplace plugin', kindId: 'marketplace' as const },
    ],
    { title: 'Where should the reviewed skill be installed?', placeHolder: 'Choose Repo, User Global, or a specific Private Marketplace' },
  );
  if (!destPick) return undefined;

  if (destPick.kindId === 'global') {
    const root = agyConfigDir();
    return { label: `User Global (${path.join(root, 'skills')})`, skillsDir: path.join(root, 'skills'), originRoot: root };
  }

  if (destPick.kindId === 'repo') {
    let folder = folders[0];
    if (folders.length > 1) {
      const picked = await vscode.window.showQuickPick(
        folders.map(f => ({ label: f.name, description: f.uri.fsPath, folder: f })),
        { title: 'Select Repository', placeHolder: 'Choose which workspace repository' },
      );
      if (!picked) return undefined;
      folder = picked.folder;
    }
    const root = path.join(folder.uri.fsPath, '.agents');
    return { label: `Repo ${folder.name} (${path.join(root, 'skills')})`, skillsDir: path.join(root, 'skills'), originRoot: root };
  }

  // Specific Private Marketplace
  const discovered = discoverPrivateMarketplaces();
  const marketPick = await vscode.window.showQuickPick(
    [
      ...discovered.map(m => ({ label: `$(package) ${m.name}`, description: `${m.plugins.length} plugin${m.plugins.length === 1 ? '' : 's'} · ${m.dir}`, market: m as PrivateMarketplace | undefined })),
      { label: '$(folder-opened) Browse for a private marketplace folder...', description: 'Select any local marketplace directory', market: undefined as PrivateMarketplace | undefined },
    ],
    { title: 'Select Private Marketplace', placeHolder: 'Pick a local private marketplace' },
  );
  if (!marketPick) return undefined;

  let market = marketPick.market;
  if (!market) {
    const uris = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: 'Select Private Marketplace' });
    if (!uris?.length) return undefined;
    const dir = uris[0].fsPath;
    market = inspectPrivateMarketplace(path.basename(dir), dir, 'custom');
  }

  const defaultNewPlugin = staged[0]?.name ?? 'imported-skills';
  const pluginChoices: { label: string; description: string; skillsDir?: string; createPlugin?: boolean }[] = [
    ...market.plugins.map(p => ({ label: `$(extensions) ${p.name}`, description: path.join(p.dir, 'skills'), skillsDir: path.join(p.dir, 'skills') })),
    ...(market.hasTopLevelSkills ? [{ label: '$(folder) Marketplace root skills/', description: path.join(market.dir, 'skills'), skillsDir: path.join(market.dir, 'skills') }] : []),
    { label: `$(add) Create new plugin in ${market.name}...`, description: path.join(market.dir, 'plugins', '<plugin-name>', 'skills'), createPlugin: true },
  ];

  const pluginPick = await vscode.window.showQuickPick(pluginChoices, {
    title: `Target plugin in ${market.name}`,
    placeHolder: 'Choose an existing plugin or create a new one',
  });
  if (!pluginPick) return undefined;

  if (pluginPick.createPlugin) {
    const name = (
      await vscode.window.showInputBox({
        title: `New plugin in ${market.name}`,
        prompt: 'Plugin folder name',
        value: defaultNewPlugin,
        validateInput: v => validateName(v.trim()),
      })
    )?.trim();
    if (!name) return undefined;
    const pluginDir = ensurePrivateMarketplacePlugin(market.dir, name);
    return { label: `${market.name}/${name}`, skillsDir: path.join(pluginDir, 'skills') };
  }

  return { label: `${market.name} (${pluginPick.skillsDir!})`, skillsDir: pluginPick.skillsDir! };
}

/**
 * Imports a skill from a public marketplace (skills.sh or GitHub URL) in three steps:
 * 1. User pastes the URL and the skill is staged in a temporary folder.
 * 2. Automated security review inspects every file and presents findings before any install.
 * 3. User chooses the destination: Repository, User Global, or a specific Private Marketplace.
 */
export async function importSkillFromMarketplace(address?: string, onRefresh?: () => void): Promise<void> {
  if (address === undefined) {
    address = await vscode.window.showInputBox({
      title: 'Import Skill from Public Marketplace',
      prompt: 'Paste a skills.sh or GitHub URL (or owner/repo/skill)',
      placeHolder: 'https://skills.sh/owner/repo/skill',
      ignoreFocusOut: true,
      validateInput: v => (v.trim() ? undefined : 'Enter a public marketplace URL or owner/repo.'),
    });
  }
  address = address?.trim();
  if (!address) return;

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-public-skill-'));
  try {
    const run = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching skill from ${address}...` },
      () => runSkills(addArgs(address!), stage),
    );
    let staged = findStaged(stage).filter(s => !validateName(s.name));
    if (!staged.length) {
      void vscode.window.showErrorMessage(`No skill was found at ${address}: ${lastLine(run.out)}`);
      return;
    }

    if (staged.length > 1) {
      const chosen = await vscode.window.showQuickPick(
        staged.map(s => ({ label: `$(mortar-board) ${s.name}`, description: s.skillPath ?? s.source ?? '', picked: true, skill: s })),
        { title: `Select skills from ${address}`, placeHolder: 'Choose which skills to review and import', canPickMany: true },
      );
      if (!chosen?.length) return;
      staged = chosen.map(c => c.skill);
    }

    // Step 2: Security review
    const reviews: SkillSecurityReview[] = staged.map(s => reviewSkillSecurity(s.name, s.dir));
    const totalHigh = reviews.reduce((n, r) => n + r.counts.high, 0);
    const totalMedium = reviews.reduce((n, r) => n + r.counts.medium, 0);
    const totalLow = reviews.reduce((n, r) => n + r.counts.low, 0);
    const verdict = totalHigh > 0 ? 'HIGH RISK' : totalMedium > 0 ? 'WARNINGS' : 'PASS';

    const out = getReviewChannel();
    out.clear();
    out.appendLine(formatSecurityReview(reviews, address));

    for (;;) {
      const topFindings = reviews
        .flatMap(r => r.findings.map(f => `[${f.severity.toUpperCase()}] ${r.skillName}/${f.file}:${f.line} — ${f.rule}`))
        .slice(0, 3);
      const summaryDetail = topFindings.length ? topFindings.join(' · ') : `Scanned ${reviews.reduce((n, r) => n + r.files.length, 0)} file(s); no security issues found.`;
      const decision = await vscode.window.showQuickPick(
        [
          {
            label: totalHigh > 0 ? '$(warning) Continue anyway and choose destination' : '$(shield) Continue to choose destination',
            description: `${verdict} (${totalHigh} high, ${totalMedium} medium, ${totalLow} info)`,
            detail: summaryDetail,
            action: 'continue' as const,
          },
          { label: '$(output) Inspect full security report', description: 'Open the Security Review output channel', action: 'report' as const },
          { label: '$(close) Cancel import', description: 'Discard staged files without installing', action: 'cancel' as const },
        ],
        { title: `Security Review: ${staged.map(s => s.name).join(', ')} — ${verdict}`, placeHolder: 'Review the security scan before choosing where to install', ignoreFocusOut: true },
      );
      if (!decision || decision.action === 'cancel') return;
      if (decision.action === 'report') {
        out.show(true);
        continue;
      }
      break;
    }

    // Step 3: Destination (Repo | User Global | Specific Private Marketplace)
    const dest = await pickMarketplaceDestination(staged);
    if (!dest) return;

    const existing = staged.filter(s => fs.existsSync(path.join(dest.skillsDir, s.name, 'SKILL.md')));
    let overwrite = false;
    if (existing.length) {
      const mode = await vscode.window.showQuickPick(
        [
          { label: 'Skip existing skills', description: `Leave ${existing.map(s => s.name).join(', ')} untouched`, overwrite: false },
          { label: 'Overwrite existing skills', description: `Replace ${existing.map(s => s.name).join(', ')}`, overwrite: true },
        ],
        { title: `${existing.length} skill${existing.length === 1 ? '' : 's'} already exist at destination` },
      );
      if (!mode) return;
      overwrite = mode.overwrite;
    }

    const added: string[] = [];
    const skipped: string[] = [];
    for (const s of staged) {
      const targetDir = path.join(dest.skillsDir, s.name);
      if (fs.existsSync(path.join(targetDir, 'SKILL.md')) && !overwrite) {
        skipped.push(s.name);
        continue;
      }
      fs.rmSync(targetDir, { recursive: true, force: true });
      fs.mkdirSync(dest.skillsDir, { recursive: true });
      fs.cpSync(s.dir, targetDir, { recursive: true, dereference: true });
      if (dest.originRoot) {
        const source = s.source ?? sourceOf(address);
        recordOrigin(dest.originRoot, s.name, { source, sourceType: 'github', url: `https://github.com/${source}.git`, path: s.skillPath ?? '', hash: folderHash(targetDir) });
      }
      added.push(s.name);
    }

    if (added.length) onRefresh?.();
    const msg = [
      added.length ? `Imported ${added.join(', ')} into ${dest.label}.` : '',
      skipped.length ? `Skipped existing: ${skipped.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const act = await vscode.window.showInformationMessage(msg || 'Nothing imported.', 'Show Security Report');
    if (act === 'Show Security Report') out.show(true);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
