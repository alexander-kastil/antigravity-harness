import * as vscode from 'vscode';
import * as os from 'os';
import { launchAgy } from './agy-launch';

/** Where a terminal opens: the editor area by default, beside an open file, or the bottom panel when the owner chose it. */
export function terminalLocation(): vscode.TerminalLocation | vscode.TerminalEditorLocationOptions {
  const cfg = vscode.workspace.getConfiguration('antigravityHarness');
  if (cfg.get<string>('terminal.location') === 'panel') return vscode.TerminalLocation.Panel;
  const hasEditors = vscode.window.tabGroups.all.some(g => g.tabs.some(t => !(t.input instanceof vscode.TabInputTerminal)));
  return hasEditors && cfg.get<boolean>('terminal.openToSide', true) ? { viewColumn: vscode.ViewColumn.Beside } : vscode.TerminalLocation.Editor;
}

/** Opens a terminal at the configured location, shows it and returns it. */
export function openTerminal(options: Omit<vscode.TerminalOptions, 'location'>): vscode.Terminal {
  const t = vscode.window.createTerminal({ ...options, location: terminalLocation() });
  t.show(false);
  return t;
}

/** The executable that starts agy in every terminal the extension opens: antigravityHarness.terminal.command, `agy` when empty. */
export function agyExecutable(): string {
  return vscode.workspace.getConfiguration('antigravityHarness').get<string>('terminal.command', 'agy').trim() || 'agy';
}

/** A line that starts an interactive agy session: the command, the configured extra arguments, then `rest`. */
export function agyCommand(rest = ''): string {
  const args = vscode.workspace.getConfiguration('antigravityHarness').get<string>('terminal.args', '').trim();
  return [agyExecutable(), args, rest].filter(Boolean).join(' ');
}

/** The folder a new agy terminal starts in: the active editor's workspace folder, else the first one, else home. */
export function defaultCwd(): string {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const folder = (uri && vscode.workspace.getWorkspaceFolder(uri)) || vscode.workspace.workspaceFolders?.[0];
  return folder?.uri.fsPath || os.homedir();
}

/** A name no open terminal carries, so every new agy terminal is told apart. */
export function uniqueTerminalName(base: string): string {
  const used = new Set(vscode.window.terminals.map(t => t.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} (${i})`)) return `${base} (${i})`;
}

/** Opens agy in a terminal at the folder (the workspace folder when none is given). */
export function openAgyHere(folder?: string): void {
  launchAgy(folder);
}

/** Opens a new agy terminal. */
export function newAgyTerminal(): void {
  launchAgy();
}
