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

/** The raw executable path for spawning agy directly (without shell quoting). */
export function agyBinary(configuredCommand = ''): string {
  const trimmed = configuredCommand.trim();
  if (trimmed && trimmed !== 'agy') return trimmed;
  if (onPath()) return 'agy';
  if (process.platform !== 'win32') return 'agy';
  return path.join(home(), '.gemini', 'bin', 'agy.exe');
}

/** The command that starts agy: `agy` when it is on PATH, otherwise ~/.gemini/bin/agy.exe on Windows. */
export function agyCommand(): string {
  const exe = agyBinary();
  // A path with spaces needs the PowerShell call operator, the default shell of a Windows terminal.
  return exe.includes(' ') ? `& "${exe}"` : exe;
}

/** Builds the command line for an interactive agy session from the configured command, extra args and any trailing arguments. */
export function buildAgyCommand(configuredCommand: string, configuredArgs: string, rest = ''): string {
  const trimmed = configuredCommand.trim();
  const exe = !trimmed || trimmed === 'agy' ? agyCommand() : trimmed;
  return [exe, configuredArgs.trim(), rest.trim()].filter(Boolean).join(' ');
}

export type TerminalPlacement = 'panel' | 'editor' | 'beside';

/** Where an agy terminal opens: the bottom panel when configured, beside open files in the editor area when openToSide is on, else in the editor area. */
export function resolveTerminalLocation(location: string, openToSide: boolean, hasNonTerminalEditors: boolean): TerminalPlacement {
  if (location === 'panel') return 'panel';
  return hasNonTerminalEditors && openToSide ? 'beside' : 'editor';
}

/** A name no open terminal carries, so every new agy terminal is told apart. */
export function nextTerminalName(base: string, existingNames: Iterable<string>): string {
  const used = new Set(existingNames);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} (${i})`)) return `${base} (${i})`;
}

/** The text typed into the terminal for selected explorer items: one `@` mention each, quoted when the path holds a space, ending in a space, no Enter. */
export function mentionText(files: string[]): string {
  return files.map(f => (/\s/.test(f) ? `@"${f}"` : `@${f}`)).join(' ') + ' ';
}
