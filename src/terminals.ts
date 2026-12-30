import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { agyCommand as defaultAgyExecutable, buildAgyCommand, mentionText, nextTerminalName, resolveTerminalLocation } from './agy-launch';

/** Where a terminal opens: the editor area by default, beside an open file, or the bottom panel when the owner chose it. */
export function terminalLocation(): vscode.TerminalLocation | vscode.TerminalEditorLocationOptions {
  const cfg = vscode.workspace.getConfiguration('antigravityHarness');
  const hasEditors = vscode.window.tabGroups.all.some(g => g.tabs.some(t => !(t.input instanceof vscode.TabInputTerminal)));
  const placement = resolveTerminalLocation(cfg.get<string>('terminal.location', 'editor'), cfg.get<boolean>('terminal.openToSide', true), hasEditors);
  if (placement === 'panel') return vscode.TerminalLocation.Panel;
  return placement === 'beside' ? { viewColumn: vscode.ViewColumn.Beside } : vscode.TerminalLocation.Editor;
}

/** Opens a terminal at the configured location, shows it and returns it. */
export function openTerminal(options: Omit<vscode.TerminalOptions, 'location'>): vscode.Terminal {
  const t = vscode.window.createTerminal({ ...options, location: terminalLocation() });
  t.show(false);
  return t;
}

/** The executable that starts agy in every terminal the extension opens: antigravityHarness.terminal.command, or `agy` / ~/.gemini/bin/agy.exe when empty or `agy`. */
export function agyExecutable(): string {
  const configured = vscode.workspace.getConfiguration('antigravityHarness').get<string>('terminal.command', 'agy').trim();
  return !configured || configured === 'agy' ? defaultAgyExecutable() : configured;
}

/** A line that starts an interactive agy session: the command, the configured extra arguments, then `rest`. */
export function agyCommand(rest = ''): string {
  const cfg = vscode.workspace.getConfiguration('antigravityHarness');
  return buildAgyCommand(cfg.get<string>('terminal.command', 'agy'), cfg.get<string>('terminal.args', ''), rest);
}

/** The folder a new agy terminal starts in: the active editor's workspace folder, else the first one, else home. */
export function defaultCwd(): string {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const folder = (uri && vscode.workspace.getWorkspaceFolder(uri)) || vscode.workspace.workspaceFolders?.[0];
  return folder?.uri.fsPath || os.homedir();
}

/** A name no open terminal carries, so every new agy terminal is told apart. */
export function uniqueTerminalName(base: string): string {
  return nextTerminalName(base, vscode.window.terminals.map(t => t.name));
}

/** Opens agy in a terminal at the folder (picking a workspace folder when several are open and none is given). */
export async function openAgyHere(folder?: string): Promise<vscode.Terminal | undefined> {
  let cwd = folder;
  let label = folder ? path.basename(folder) : undefined;
  if (!cwd) {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length > 1) {
      const pick = await vscode.window.showQuickPick(
        [
          ...folders.map(f => ({ label: `$(repo) ${f.name}`, description: f.uri.fsPath, cwd: f.uri.fsPath, name: f.name })),
          { label: '$(home) Home folder', description: os.homedir(), cwd: os.homedir(), name: 'home' },
        ],
        { title: 'Open agy in', matchOnDescription: true }
      );
      if (!pick) return undefined;
      cwd = pick.cwd;
      label = pick.name;
    } else {
      cwd = folders[0]?.uri.fsPath || os.homedir();
      label = folders[0]?.name || 'home';
    }
  }
  const t = openTerminal({ name: uniqueTerminalName(label ? `agy: ${label}` : 'agy'), cwd });
  t.sendText(agyCommand());
  return t;
}

/** Opens a new agy terminal in the editor area (beside open files by default). */
export function newAgyTerminal(): vscode.Terminal {
  const t = openTerminal({ name: uniqueTerminalName('agy'), cwd: defaultCwd() });
  t.sendText(agyCommand());
  return t;
}

/** Moves the active terminal into the editor area, beside open files when openToSide is enabled. */
export async function moveTerminalToEditor(): Promise<void> {
  if (!vscode.window.activeTerminal) {
    void vscode.window.showInformationMessage('Open a terminal first, then move it to the editor area.');
    return;
  }
  await vscode.commands.executeCommand('workbench.action.terminal.moveToEditor');
  const openToSide = vscode.workspace.getConfiguration('antigravityHarness').get<boolean>('terminal.openToSide', true);
  if (openToSide && vscode.window.tabGroups.activeTabGroup.tabs.some(t => !(t.input instanceof vscode.TabInputTerminal))) {
    await vscode.commands.executeCommand('workbench.action.moveEditorToNextGroup');
  }
}

/** Types selected explorer files or folders as `@` mentions into the active terminal without pressing Enter. */
export function addToAgyContext(clicked?: vscode.Uri, selected?: vscode.Uri[]): void {
  const uris = selected?.length ? selected : clicked ? [clicked] : [];
  const files = uris.filter(u => u.scheme === 'file').map(u => u.fsPath);
  if (!files.length) return;
  const terminal = vscode.window.activeTerminal;
  if (terminal) terminal.sendText(mentionText(files), false);
  else void vscode.window.showWarningMessage('Open an agy terminal first, then add files to its context.');
}
