// F1 command "Antigravity Harness: Convert Harness to AGENTS.md": converts the open workspace's Antigravity harness
// (GEMINI.md, .agents/rules/*.md, and optionally Global rules/skills) into the open AGENTS.md + .agents/skills
// convention without modifying any existing Antigravity source files.
import * as path from 'path';
import * as vscode from 'vscode';
import {
  AgentsMdSourceItem,
  ExistingPolicy,
  analyzeHarnessForAgentsMd,
  convertHarnessToAgentsMd,
  formatAgentsMdReport,
} from './agents-md-convert';
import { home } from './agy-paths';
import { refreshAll } from './commands';

let channel: vscode.OutputChannel | undefined;

function reportChannel(): vscode.OutputChannel {
  if (!channel) channel = vscode.window.createOutputChannel('Antigravity Harness: Convert to AGENTS.md');
  return channel;
}

function compactPath(fullPath: string): string {
  const userHome = home();
  if (fullPath.toLowerCase().startsWith(userHome.toLowerCase())) {
    const rest = fullPath.slice(userHome.length);
    if (!rest || rest.startsWith(path.sep) || rest.startsWith('/')) return `~${rest}`;
  }
  return fullPath;
}

async function pickWorkspace(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) {
    void vscode.window.showWarningMessage('Open a workspace folder first to convert its harness to AGENTS.md.');
    return undefined;
  }
  if (folders.length === 1) return folders[0];
  const picked = await vscode.window.showQuickPick(
    folders.map(f => ({ label: `$(folder) ${f.name}`, description: compactPath(f.uri.fsPath), folder: f })),
    { title: 'Convert Harness to AGENTS.md', placeHolder: 'Select the workspace folder to convert' },
  );
  return picked?.folder;
}

const ICON: Record<AgentsMdSourceItem['kind'], string> = {
  instructions: '$(note)',
  rule: '$(law)',
  skill: '$(mortar-board)',
};

/** Runs F1 "Antigravity Harness: Convert Harness to AGENTS.md". */
export async function convertToAgentsMd(onRefresh: () => void): Promise<void> {
  const folder = await pickWorkspace();
  if (!folder) return;

  const analysis = analyzeHarnessForAgentsMd(folder.uri.fsPath, { workspaceName: folder.name, includeGlobal: true });
  if (!analysis.items.length) {
    void vscode.window.showInformationMessage(`No GEMINI.md, rules, or global skills found to convert for ${folder.name}.`);
    return;
  }

  type Pick = vscode.QuickPickItem & { item?: AgentsMdSourceItem };
  const groups = new Map<string, AgentsMdSourceItem[]>();
  for (const item of analysis.items) {
    const list = groups.get(item.scopeLabel) ?? [];
    list.push(item);
    groups.set(item.scopeLabel, list);
  }

  const picks: Pick[] = [];
  for (const [label, group] of groups) {
    picks.push({ label, kind: vscode.QuickPickItemKind.Separator });
    for (const item of group) {
      const targetRel = path.relative(folder.uri.fsPath, item.targetPath).replace(/\\/g, '/');
      picks.push({
        label: `${ICON[item.kind]} ${item.name}`,
        description: [item.kind, item.globs ? `globs: ${item.globs}` : '', item.existsAtTarget ? 'exists' : ''].filter(Boolean).join(' · '),
        detail: `-> ${targetRel}${item.description ? ` · ${item.description}` : ''}`,
        picked: item.scope === 'workspace',
        item,
      });
    }
  }

  const chosen = await vscode.window.showQuickPick(picks, {
    title: `Convert Harness to AGENTS.md (${folder.name})`,
    placeHolder: 'Select instructions, rules, and optional global skills to export to AGENTS.md',
    canPickMany: true,
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true,
  });
  if (!chosen?.length) return;

  const selected = chosen.map(c => c.item).filter((i): i is AgentsMdSourceItem => !!i);
  if (!selected.length) return;

  let existingAgentsMd: ExistingPolicy = 'overwrite';
  const touchesExistingAgentsMd = selected.some(i => i.kind !== 'skill' && i.existsAtTarget);
  if (touchesExistingAgentsMd) {
    const mode = await vscode.window.showQuickPick(
      [
        { label: 'Append sections', description: 'Keep existing AGENTS.md content and append converted sections', policy: 'append' as ExistingPolicy },
        { label: 'Overwrite AGENTS.md', description: 'Replace existing AGENTS.md with the converted output', policy: 'overwrite' as ExistingPolicy },
        { label: 'Skip existing AGENTS.md', description: 'Leave existing AGENTS.md files untouched', policy: 'skip' as ExistingPolicy },
      ],
      {
        title: 'AGENTS.md already exists',
        placeHolder: 'How should existing AGENTS.md files be handled?',
      },
    );
    if (!mode) return;
    existingAgentsMd = mode.policy;
  }

  const result = convertHarnessToAgentsMd(analysis, selected, { existingAgentsMd, emitNestedRules: true });
  const out = reportChannel();
  out.clear();
  out.appendLine(formatAgentsMdReport(analysis, result));

  if (result.writtenFiles.length) refreshAll(onRefresh);

  const summary = [
    result.writtenFiles.length ? `Converted harness to AGENTS.md (${result.writtenFiles.length} file${result.writtenFiles.length === 1 ? '' : 's'} written).` : 'No files written.',
    result.skippedFiles.length ? `Skipped ${result.skippedFiles.length}.` : '',
    result.failed.length ? `Failed ${result.failed.length}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const actions = ['Show Report', ...(result.writtenFiles.includes(analysis.rootAgentsMdPath) ? ['Open AGENTS.md'] : [])];
  const notify = result.failed.length ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  const action = await notify(summary, ...actions);
  if (action === 'Show Report') out.show(true);
  else if (action === 'Open AGENTS.md') {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(analysis.rootAgentsMdPath));
    await vscode.window.showTextDocument(doc);
  }
}
