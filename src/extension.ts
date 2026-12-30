import * as vscode from 'vscode';
import { convertToAgentsMd } from './agents-md-command';
import { agyConfigDir } from './agy-paths';
import { importFromClaude } from './claude-import-command';
import { connectClaudeMarketplace, syncClaudeMarketplaces } from './claude-marketplace-command';
import { registerAssetCommands } from './commands';
import { Category, KINDS, ScopeView } from './harness';
import { HarnessPanel } from './panel';
import { scanScopes } from './providers';
import { registerQuota } from './quota';
import { addSkillFromUrl, importSkillFromMarketplace, updateSkills } from './skills-commands';
import { addToAgyContext, moveTerminalToEditor, newAgyTerminal, openAgyHere } from './terminals';
import { HarnessTree } from './tree';

/** The kinds of every scope merged, for the tree: one category per kind in the order of the standard. */
export function categoriesOf(views: ScopeView[]): Category[] {
  return KINDS.map(info => ({ ...info, items: views.flatMap(v => v.categories.find(c => c.kind === info.kind)?.items ?? []) }));
}

/** Runs a command that is not built yet, or fails, and shows its message instead of an unhandled rejection. */
function safely(fn: (...args: unknown[]) => unknown): (...args: unknown[]) => Promise<void> {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      void vscode.window.showErrorMessage(String((err as Error)?.message ?? err));
    }
  };
}

export function activate(context: vscode.ExtensionContext): void {
  const tree = new HarnessTree();
  const onRefresh = () => tree.setCategories(categoriesOf(scanScopes()));
  context.subscriptions.push(vscode.window.createTreeView('antigravityHarness.tree', { treeDataProvider: tree, showCollapseAll: true }));
  onRefresh();

  // A change in the global config or in a workspace's .agents folder refreshes the tree and the open panel.
  let timer: NodeJS.Timeout | undefined;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      onRefresh();
      HarnessPanel.update();
    }, 300);
  };
  const watchers = [
    vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(agyConfigDir(), '**/*')),
    ...(vscode.workspace.workspaceFolders ?? []).map(folder => vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, '.agents/**/*'))),
  ];
  for (const watcher of watchers) {
    watcher.onDidCreate(changed);
    watcher.onDidChange(changed);
    watcher.onDidDelete(changed);
    context.subscriptions.push(watcher);
  }
  context.subscriptions.push({ dispose: () => clearTimeout(timer) });

  const status = vscode.window.createStatusBarItem('antigravityHarness.status', vscode.StatusBarAlignment.Left, 0);
  status.name = 'Antigravity Harness';
  status.text = '$(sparkle) Antigravity Harness';
  status.tooltip = 'Open Antigravity Harness (Ctrl+Alt+G)';
  status.command = 'antigravityHarness.open';
  status.show();

  registerAssetCommands(context, onRefresh);
  context.subscriptions.push(
    status,
    ...registerQuota({ state: context.globalState }),
    vscode.commands.registerCommand('antigravityHarness.openAgyHere', safely(arg => openAgyHere(typeof arg === 'string' ? arg : undefined))),
    vscode.commands.registerCommand('antigravityHarness.newAgyTerminal', safely(() => newAgyTerminal())),
    vscode.commands.registerCommand('antigravityHarness.moveTerminalToEditor', safely(() => moveTerminalToEditor())),
    vscode.commands.registerCommand('antigravityHarness.addToAgyContext', safely((clicked, selected) => addToAgyContext(clicked as vscode.Uri | undefined, selected as vscode.Uri[] | undefined))),
    vscode.commands.registerCommand('antigravityHarness.addSkillFromUrl', safely(arg => addSkillFromUrl(typeof arg === 'string' ? arg : undefined))),
    vscode.commands.registerCommand('antigravityHarness.importSkillFromMarketplace', safely(arg => importSkillFromMarketplace(typeof arg === 'string' ? arg : undefined, () => { onRefresh(); HarnessPanel.update(); }))),
    vscode.commands.registerCommand('antigravityHarness.updateSkills', safely(() => updateSkills())),
    vscode.commands.registerCommand('antigravityHarness.importFromClaude', safely(() => importFromClaude(onRefresh))),
    vscode.commands.registerCommand('antigravityHarness.connectClaudeMarketplace', safely(() => connectClaudeMarketplace(onRefresh))),
    vscode.commands.registerCommand('antigravityHarness.syncClaudeMarketplaces', safely(() => syncClaudeMarketplaces(onRefresh))),
    vscode.commands.registerCommand('antigravityHarness.convertToAgentsMd', safely(() => convertToAgentsMd(onRefresh))),
  );
}

export function deactivate(): void {
  // Nothing to release: every subscription is disposed with the context.
}
