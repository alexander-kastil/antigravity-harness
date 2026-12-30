import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { agyBinary } from './agy-launch';
import { agyHomeDir, geminiDir } from './agy-paths';
import { hoverMarkdownText, parseAgyUsage, QuotaBucket, quotaLevel, QuotaThresholds, statusSummary } from './quota-model';

const SAVED = 'quota.lastReading';

function intSetting(key: string, fallback: number, min: number, max: number): number {
  const raw = vscode.workspace.getConfiguration('antigravityHarness').get<number>(key, fallback);
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

function thresholds(): QuotaThresholds {
  const warn = intSetting('quota.warnRemainingPercent', 25, 1, 100);
  const crit = Math.min(warn, intSetting('quota.criticalRemainingPercent', 10, 1, 100));
  return { warn, crit };
}

/** Runs `agy usage --json` without blocking the extension host and returns parsed remaining-quota buckets. */
function fetchAgyUsage(): Promise<QuotaBucket[] | undefined> {
  const configured = vscode.workspace.getConfiguration('antigravityHarness').get<string>('terminal.command', 'agy');
  const bin = agyBinary(configured);
  const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
  return new Promise(resolve => {
    execFile(
      bin,
      ['usage', '--json'],
      { windowsHide: true, timeout: 20_000, maxBuffer: 2 * 1024 * 1024, shell: useShell },
      (err, stdout) => {
        if (err || !stdout) return resolve(undefined);
        const parsed = parseAgyUsage(stdout);
        resolve(parsed.length ? parsed : undefined);
      }
    );
  });
}

/** True when any Antigravity session folder changed in the last 10 minutes. */
function isRecentlyActive(): boolean {
  const cutoff = Date.now() - 10 * 60_000;
  const dirs = [
    path.join(agyHomeDir(), 'brain'),
    path.join(geminiDir(), 'antigravity-cli', 'brain'),
    path.join(agyHomeDir(), 'conversations'),
  ];
  for (const dir of dirs) {
    try {
      if (fs.statSync(dir).mtimeMs >= cutoff) return true;
      for (const entry of fs.readdirSync(dir)) {
        try {
          if (fs.statSync(path.join(dir, entry)).mtimeMs >= cutoff) return true;
        } catch {
          // Ignore unreadable entries.
        }
      }
    } catch {
      // Folder may not exist yet.
    }
  }
  return false;
}

export interface QuotaDeps {
  state?: vscode.Memento;
}

/** Registers the right-side status bar indicator showing Antigravity's remaining subscription grant. */
export function registerQuota(deps: QuotaDeps = {}): vscode.Disposable[] {
  const item = vscode.window.createStatusBarItem('antigravityHarness.quota', vscode.StatusBarAlignment.Right, 99);
  item.name = 'Antigravity remaining grant';
  item.command = 'antigravityHarness.open';

  const saved = deps.state?.get<{ buckets: QuotaBucket[]; fetchedAt: number }>(SAVED);
  let buckets: QuotaBucket[] = Array.isArray(saved?.buckets) ? saved.buckets : [];
  let fetchedAt: number | undefined = buckets.length ? saved?.fetchedAt : undefined;
  let failures = 0;
  let stale = buckets.length > 0;
  let timer: NodeJS.Timeout | undefined;
  let disposed = false;
  let running = false;

  const enabled = () => vscode.workspace.getConfiguration('antigravityHarness').get<boolean>('quota.enabled', true);

  const render = () => {
    const summary = statusSummary(buckets);
    if (!summary) {
      item.hide();
      return;
    }
    const t = thresholds();
    const lv = quotaLevel(summary.lowestRemaining, t);
    item.text = summary.text;
    item.backgroundColor =
      lv === 'critical'
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : lv === 'low'
          ? new vscode.ThemeColor('statusBarItem.warningBackground')
          : undefined;
    const isLight =
      vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light ||
      vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrastLight;
    const md = new vscode.MarkdownString(hoverMarkdownText(buckets, Date.now(), isLight, t, fetchedAt, stale), true);
    md.supportHtml = true;
    item.tooltip = md;
    item.show();
  };

  const poll = async () => {
    timer = undefined;
    if (disposed || !enabled()) return;
    running = true;
    let delay = isRecentlyActive()
      ? intSetting('quota.activeRefreshSeconds', 60, 10, 3600) * 1000
      : intSetting('quota.idleRefreshSeconds', 120, 10, 3600) * 1000;

    const next = await fetchAgyUsage();
    if (next) {
      buckets = next;
      fetchedAt = Date.now();
      void deps.state?.update(SAVED, { buckets, fetchedAt });
      failures = 0;
      stale = false;
    } else {
      failures++;
      stale = buckets.length > 0;
      delay = Math.min(3600_000, (buckets.length ? 60_000 : 15_000) * 2 ** (failures - 1));
    }

    running = false;
    if (disposed || !enabled()) return;
    render();
    timer = setTimeout(poll, delay);
  };

  const apply = () => {
    if (enabled()) {
      render();
      if (!running && !timer) void poll();
    } else {
      if (timer) clearTimeout(timer);
      timer = undefined;
      item.hide();
    }
  };

  apply();
  const redraw = setInterval(() => enabled() && render(), 30_000);

  return [
    item,
    { dispose: () => clearInterval(redraw) },
    {
      dispose: () => {
        disposed = true;
        if (timer) clearTimeout(timer);
      },
    },
    vscode.window.onDidChangeActiveColorTheme(() => enabled() && render()),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('antigravityHarness.quota') && !e.affectsConfiguration('antigravityHarness.terminal.command')) return;
      apply();
      if (enabled()) render();
    }),
  ];
}
