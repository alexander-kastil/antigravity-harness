import * as fs from 'fs';
import * as path from 'path';
import { home } from './agy-paths';

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Whether an `agy` file sits in a PATH folder: the file names PATH holds for `agy`, with the Windows extensions. */
function onPath(): boolean {
  const names = process.platform === 'win32'
    ? ['agy', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean).map(ext => `agy${ext.toLowerCase()}`)]
    : ['agy'];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some(dir => names.some(name => isFile(path.join(dir, name))));
}

/** The command that starts agy: `agy` when it is on PATH, otherwise ~/.gemini/bin/agy.exe on Windows. */
export function agyCommand(): string {
  if (onPath()) return 'agy';
  if (process.platform !== 'win32') return 'agy';
  const exe = path.join(home(), '.gemini', 'bin', 'agy.exe');
  // A path with spaces needs the PowerShell call operator, the default shell of a Windows terminal.
  return exe.includes(' ') ? `& "${exe}"` : exe;
}

/** Opens a terminal named "agy" in the folder (the first workspace folder when none is given) and runs agyCommand() in it. */
export function launchAgy(folder?: string): void {
  // Loaded here, not at the top, so the unit tests can import agyCommand() outside the extension host.
  const vscode = require('vscode') as typeof import('vscode');
  const cwd = folder || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const terminal = vscode.window.createTerminal({ name: 'agy', cwd });
  terminal.show(false);
  terminal.sendText(agyCommand());
}
