// F1 command "Antigravity Harness: Import from Claude": analyzes the Claude Code harness for the open workspace(s),
// Global (~/.claude, ~/.claude.json) and Marketplace plugins, lets the user pick items, imports them into Antigravity,
// refreshes the tree and panel, and logs a full report to an output channel.
import * as path from 'path';
import * as vscode from 'vscode';
import { home } from './agy-paths';
import {
  ClaudeItem,
  ClaudeItemKind,
  ClaudePluginContents,
  analyzeClaudeHarness,
  formatAnalysisSummary,
  formatImportReport,
  importClaudeItems,
} from './claude-import';
import { refreshAll } from './commands';
import { HarnessPanel } from './panel';

interface PickEntry extends vscode.QuickPickItem {
  item?: ClaudeItem;
}

const KIND_ICON: Record<ClaudeItemKind, string> = {
  instructions: '$(note)',
  rule: '$(law)',
  skill: '$(mortar-board)',
  command: '$(terminal)',
  agent: '$(hubot)',
  hook: '$(zap)',
  mcp: '$(server)',
  plugin: '$(extensions)',
};

let channel: vscode.OutputChannel | undefined;

function reportChannel(): vscode.OutputChannel {
  if (!channel) channel = vscode.window.createOutputChannel('Antigravity Harness: Import from Claude');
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

function pluginParts(contents: ClaudePluginContents): string {
  const parts: string[] = [];
  if (contents.skills.length) parts.push(`${contents.skills.length} skill${contents.skills.length === 1 ? '' : 's'}`);
  if (contents.commands.length) parts.push(`${contents.commands.length} command${contents.commands.length === 1 ? '' : 's'}`);
  if (contents.agents.length) parts.push(`${contents.agents.length} agent${contents.agents.length === 1 ? '' : 's'}`);
  if (contents.rules.length) parts.push(`${contents.rules.length} rule${contents.rules.length === 1 ? '' : 's'}`);
  if (contents.mcpServers.length) parts.push(`${contents.mcpServers.length} MCP`);
  if (contents.hooksCount) parts.push(`${contents.hooksCount} hook${contents.hooksCount === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function itemDescription(item: ClaudeItem): string {
  const parts: string[] = [];
  if (item.kind === 'plugin') {
    const head = item.version ? `plugin v${item.version}` : 'plugin';
    const contents = item.pluginContents ? pluginParts(item.pluginContents) : '';
    parts.push(contents ? `${head} · ${contents}` : head);
  } else if (item.kind === 'command') {
    parts.push('command → skill');
  } else {
    parts.push(item.kind);
  }
  if (item.existsInAgy) parts.push('exists');
  if (item.enabled === false) parts.push('disabled');
  return parts.join(' · ');
}

function itemDetail(item: ClaudeItem): string {
  const target = `→ ${compactPath(item.targetPath)}`;
  const note = item.notes[0];
  return note ? `${target} · ${note}` : target;
}

/** Runs the F1 "Import from Claude" flow: analyze workspace, global and marketplace Claude harness, pick items, and import. */
export async function importFromClaude(onRefresh: () => void): Promise<void> {
  const workspaces = (vscode.workspace.workspaceFolders ?? []).map(f => ({ name: f.name, path: f.uri.fsPath }));
  const analysis = analyzeClaudeHarness({ workspaces });

  const out = reportChannel();
  out.clear();
  out.appendLine(formatAnalysisSummary(analysis));

  if (!analysis.items.length) {
    if (analysis.skipped.length) {
      const action = await vscode.window.showInformationMessage(
        `No importable Claude items found (${analysis.skipped.length} skipped).`,
        'Show Report',
      );
      if (action === 'Show Report') out.show(true);
    } else {
      void vscode.window.showInformationMessage('No Claude Code harness items found for this workspace or user.');
    }
    return;
  }

  // Group items by scopeLabel preserving Workspace -> Global -> Marketplace order.
  const groups = new Map<string, ClaudeItem[]>();
  for (const item of analysis.items) {
    const bucket = groups.get(item.scopeLabel) ?? [];
    bucket.push(item);
    groups.set(item.scopeLabel, bucket);
  }

  const picks: PickEntry[] = [];
  for (const [label, group] of groups) {
    picks.push({ label, kind: vscode.QuickPickItemKind.Separator });
    for (const item of group) {
      picks.push({
        label: `${KIND_ICON[item.kind]} ${item.name}`,
        description: itemDescription(item),
        detail: itemDetail(item),
        picked: item.scope === 'workspace' && !item.existsInAgy,
        item,
      });
    }
  }

  const wsCount = analysis.items.filter(i => i.scope === 'workspace').length;
  const globalCount = analysis.items.filter(i => i.scope === 'global').length;
  const mpCount = analysis.items.filter(i => i.scope === 'marketplace').length;

  const chosen = await vscode.window.showQuickPick(picks, {
    title: `Import from Claude (${wsCount} workspace, ${globalCount} global, ${mpCount} marketplace)`,
    placeHolder: 'Select Claude items to import into Antigravity',
    canPickMany: true,
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true,
  });
  if (!chosen?.length) return;

  const selected = chosen.map(c => c.item).filter((i): i is ClaudeItem => !!i);
  if (!selected.length) return;

  let overwrite = false;
  const existing = selected.filter(i => i.existsInAgy);
  if (existing.length) {
    const mode = await vscode.window.showQuickPick(
      [
        { label: 'Skip existing items', description: `Keep ${existing.length} existing Antigravity item${existing.length === 1 ? '' : 's'} untouched`, overwrite: false },
        { label: 'Overwrite existing items', description: `Replace ${existing.length} existing Antigravity item${existing.length === 1 ? '' : 's'}`, overwrite: true },
      ],
      {
        title: `${existing.length} selected item${existing.length === 1 ? '' : 's'} already exist in Antigravity`,
        placeHolder: 'How should existing items be handled?',
      },
    );
    if (!mode) return;
    overwrite = mode.overwrite;
  }

  const report = importClaudeItems(selected, { overwrite });
  out.appendLine('');
  out.appendLine(formatImportReport(report));

  if (report.imported.length) refreshAll(onRefresh);

  const summary = [
    report.imported.length ? `Imported ${report.imported.length} item${report.imported.length === 1 ? '' : 's'} from Claude.` : '',
    report.skipped.length ? `Skipped ${report.skipped.length}.` : '',
    report.failed.length ? `Failed ${report.failed.length}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const actions = ['Show Report', ...(!HarnessPanel.isOpen() && report.imported.length ? ['Open Harness'] : [])];
  const notify = report.failed.length ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  const pickedAction = await notify(summary || 'Nothing imported.', ...actions);
  if (pickedAction === 'Show Report') out.show(true);
  else if (pickedAction === 'Open Harness') void vscode.commands.executeCommand('antigravityHarness.open');
}
