// F1 commands for Claude Code marketplaces (both Dual-Use and Convert & Sync):
// - "Antigravity Harness: Connect Claude Marketplace...": discovers local Claude marketplaces (or lets the user browse
//   to a folder), lets them choose between:
//     * Dual-Use (in-place sidecar files + live plugins.json registration so Claude Code & Antigravity share the repo)
//     * Convert & Sync (copies & converts plugins into ~/.gemini/config/plugins or .agents/plugins, leaving the Claude
//       repo completely untouched and converting agents/*.md tools too)
// - "Antigravity Harness: Sync Claude Marketplaces": refreshes all registered Dual-Use and Convert & Sync marketplaces.
import * as path from 'path';
import * as vscode from 'vscode';
import { agyConfigDir, home } from './agy-paths';
import { summarizePluginContents } from './claude-import';
import {
  MarketplaceMode,
  MarketplacePluginInfo,
  discoverClaudeMarketplaces,
  enableMarketplaceDualUse,
  formatMarketplaceReport,
  inspectClaudeMarketplace,
  readRegisteredMarketplaces,
  syncMarketplaceConvert,
  syncRegisteredMarketplaces,
} from './claude-marketplace';
import { refreshAll } from './commands';
import { HarnessPanel } from './panel';

let channel: vscode.OutputChannel | undefined;

function reportChannel(): vscode.OutputChannel {
  if (!channel) channel = vscode.window.createOutputChannel('Antigravity Harness: Claude Marketplace');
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

async function pickMarketplaceFolder(): Promise<string | undefined> {
  const discovered = discoverClaudeMarketplaces();
  type Entry = vscode.QuickPickItem & { dir?: string; browse?: boolean };
  const items: Entry[] = [
    ...discovered.map(mp => ({
      label: `$(package) ${mp.name}`,
      description: `${mp.pluginCount} plugin${mp.pluginCount === 1 ? '' : 's'}`,
      detail: compactPath(mp.dir),
      dir: mp.dir,
    })),
    {
      label: '$(folder-opened) Browse for a local Claude marketplace folder...',
      description: 'Pick a directory containing .claude-plugin/marketplace.json or plugins/',
      browse: true,
    },
  ];

  const picked = await vscode.window.showQuickPick(items, {
    title: 'Connect Claude Marketplace',
    placeHolder: discovered.length ? 'Select a local Claude marketplace or browse for a folder' : 'Browse for a local Claude marketplace folder',
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true,
  });
  if (!picked) return undefined;
  if (picked.dir) return picked.dir;

  const folders = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Select Claude Marketplace Folder',
  });
  return folders?.[0]?.fsPath;
}

async function pickMarketplaceMode(name: string): Promise<MarketplaceMode | undefined> {
  const picked = await vscode.window.showQuickPick(
    [
      {
        label: '$(plug) Dual-Use in Place (Recommended for side-by-side use)',
        description: 'Live via plugins.json · zero copy',
        detail: 'Adds .antigravity-plugin/plugin.json, mcp_config.json and command skills beside Claude files; edits take effect immediately.',
        mode: 'dual-use' as MarketplaceMode,
      },
      {
        label: '$(sync) Convert & Sync into Antigravity Plugins',
        description: 'Keeps Claude repo untouched · converts agents too',
        detail: 'Copies and converts plugins (including Claude agents/*.md tool mapping) into ~/.gemini/config/plugins or .agents/plugins with hash-based sync.',
        mode: 'convert' as MarketplaceMode,
      },
    ],
    {
      title: `How should ${name} be connected to Antigravity?`,
      placeHolder: 'Choose Dual-Use (in place) or Convert & Sync (copy & convert)',
      ignoreFocusOut: true,
    },
  );
  return picked?.mode;
}

async function pickTargetRoot(mode: MarketplaceMode): Promise<{ label: string; root: string; workspacePath?: string } | undefined> {
  const workspaces = vscode.workspace.workspaceFolders ?? [];
  const targetSuffix = mode === 'convert' ? 'plugins' : 'plugins.json';
  const globalOpt = {
    label: '$(globe) Global (~/.gemini/config)',
    description: 'Available in every Antigravity session on this machine',
    detail: compactPath(path.join(agyConfigDir(), targetSuffix)),
    root: agyConfigDir(),
    workspacePath: undefined as string | undefined,
  };
  if (!workspaces.length) return { label: 'Global', root: globalOpt.root };

  const wsOpts = workspaces.map(ws => ({
    label: `$(folder) Workspace (${ws.name})`,
    description: mode === 'convert' ? 'Converted into this workspace only' : 'Registered in this workspace only',
    detail: compactPath(path.join(ws.uri.fsPath, '.agents', targetSuffix)),
    root: path.join(ws.uri.fsPath, '.agents'),
    workspacePath: ws.uri.fsPath,
  }));

  const picked = await vscode.window.showQuickPick([globalOpt, ...wsOpts], {
    title: mode === 'convert' ? 'Where should converted plugins be written?' : 'Where should this Dual-Use marketplace be registered?',
    placeHolder: mode === 'convert' ? 'Choose Global or a Workspace plugins folder' : 'Choose Global or a Workspace plugins.json',
    ignoreFocusOut: true,
  });
  return picked ? { label: picked.label, root: picked.root, workspacePath: picked.workspacePath } : undefined;
}

function pluginDetail(plugin: MarketplacePluginInfo, mode: MarketplaceMode): string {
  const parts: string[] = [];
  if (mode === 'dual-use' && plugin.hasAntigravityManifest) parts.push('already dual-use');
  if (plugin.description) parts.push(plugin.description);
  const note = mode === 'convert' ? plugin.notes.find(n => !n.includes('left untouched (string tools:')) : plugin.notes[0];
  if (note) parts.push(note);
  return parts.join(' · ');
}

/** Runs F1 "Connect Claude Marketplace...". */
export async function connectClaudeMarketplace(onRefresh: () => void): Promise<void> {
  const folder = await pickMarketplaceFolder();
  if (!folder) return;

  const inspection = inspectClaudeMarketplace(folder);
  if (!inspection.plugins.length) {
    void vscode.window.showWarningMessage(`No Claude plugins found in ${compactPath(folder)}.`);
    return;
  }

  const mode = await pickMarketplaceMode(inspection.name);
  if (!mode) return;

  const eligible = inspection.plugins.filter(p => (mode === 'convert' ? p.convertible : p.usable));
  const ineligible = inspection.plugins.filter(p => !(mode === 'convert' ? p.convertible : p.usable));
  if (!eligible.length) {
    void vscode.window.showWarningMessage(
      `None of the ${inspection.plugins.length} plugins in ${inspection.name} are compatible with Antigravity in ${mode} mode.`,
    );
    return;
  }

  const target = await pickTargetRoot(mode);
  if (!target) return;

  type PluginPick = vscode.QuickPickItem & { plugin?: MarketplacePluginInfo };
  const picks: PluginPick[] = [
    {
      label:
        mode === 'convert'
          ? `Convertible plugins (${eligible.length}) — copied & converted into Antigravity`
          : `Usable plugins (${eligible.length}) — shared live with Claude Code`,
      kind: vscode.QuickPickItemKind.Separator,
    },
    ...eligible.map(plugin => ({
      label: `$(extensions) ${plugin.folder}`,
      description: [plugin.version ? `v${plugin.version}` : '', summarizePluginContents(plugin.contents)].filter(Boolean).join(' · '),
      detail: pluginDetail(plugin, mode),
      picked: true,
      plugin,
    })),
  ];

  const chosen = await vscode.window.showQuickPick(picks, {
    title: `Connect ${inspection.name} (${mode === 'convert' ? 'Convert & Sync' : 'Dual-Use'} · ${eligible.length} eligible${ineligible.length ? `, ${ineligible.length} skipped` : ''})`,
    placeHolder:
      mode === 'convert'
        ? 'Select plugins to convert into Antigravity (source Claude repo stays untouched)'
        : 'Select plugins to enable for Antigravity (adds .antigravity-plugin/plugin.json beside Claude files)',
    canPickMany: true,
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true,
  });
  if (!chosen?.length) return;

  const selectedFolders = chosen.map(c => c.plugin?.folder).filter((f): f is string => !!f);
  if (!selectedFolders.length) return;

  const report =
    mode === 'convert'
      ? syncMarketplaceConvert(inspection, {
          agyRoot: target.root,
          workspacePath: target.workspacePath,
          selectedFolders,
        })
      : enableMarketplaceDualUse(inspection, {
          agyRoot: target.root,
          selectedFolders,
          mirrorCommands: true,
        });

  const out = reportChannel();
  out.clear();
  out.appendLine(formatMarketplaceReport(report));

  refreshAll(onRefresh);

  let summary: string;
  let failed: number;
  if (report.mode === 'convert') {
    const converted = report.results.filter(r => r.status === 'converted').length;
    const updated = report.results.filter(r => r.status === 'updated').length;
    const unchanged = report.results.filter(r => r.status === 'unchanged').length;
    failed = report.results.filter(r => r.status === 'failed').length;
    const active = converted + updated + unchanged;
    summary = [
      `Convert & Sync finished for ${inspection.name}: ${active} plugin${active === 1 ? '' : 's'} in ${compactPath(report.targetPluginsRoot)}`,
      converted || updated
        ? `(${[converted ? `${converted} new` : '', updated ? `${updated} updated` : '', unchanged ? `${unchanged} unchanged` : ''].filter(Boolean).join(', ')}).`
        : '(all up to date).',
      failed ? `Failed: ${failed}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  } else {
    const enabled = report.results.filter(r => r.status === 'enabled').length;
    const updated = report.results.filter(r => r.status === 'updated').length;
    const unchanged = report.results.filter(r => r.status === 'unchanged').length;
    failed = report.results.filter(r => r.status === 'failed').length;
    const active = enabled + updated + unchanged;
    summary = [
      `Dual-Use enabled for ${inspection.name}: ${active} plugin${active === 1 ? '' : 's'} registered in plugins.json`,
      enabled ? `(${enabled} new${updated ? `, ${updated} updated` : ''}).` : updated ? `(${updated} updated).` : '(all up to date).',
      failed ? `Failed: ${failed}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  const actions = ['Show Report', ...(!HarnessPanel.isOpen() ? ['Open Harness'] : [])];
  const notify = failed ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  const action = await notify(summary, ...actions);
  if (action === 'Show Report') out.show(true);
  else if (action === 'Open Harness') void vscode.commands.executeCommand('antigravityHarness.open');
}

/** Runs F1 "Sync Claude Marketplaces" across Global and open Workspace roots (handles both Dual-Use and Convert & Sync). */
export async function syncClaudeMarketplaces(onRefresh: () => void): Promise<void> {
  const roots = [
    { label: 'Global', root: agyConfigDir(), workspacePath: undefined as string | undefined },
    ...(vscode.workspace.workspaceFolders ?? []).map(ws => ({
      label: `Workspace (${ws.name})`,
      root: path.join(ws.uri.fsPath, '.agents'),
      workspacePath: ws.uri.fsPath,
    })),
  ];

  const withRegistered = roots.filter(r => readRegisteredMarketplaces(r.root).length > 0);
  if (!withRegistered.length) {
    const action = await vscode.window.showInformationMessage(
      'No Claude marketplaces are connected yet.',
      'Connect Claude Marketplace...',
    );
    if (action === 'Connect Claude Marketplace...') await connectClaudeMarketplace(onRefresh);
    return;
  }

  const out = reportChannel();
  out.clear();
  let totalSynced = 0;
  let totalChanged = 0;
  let totalMissing = 0;

  for (const target of withRegistered) {
    const { reports, missing } = syncRegisteredMarketplaces(target.root, undefined, target.workspacePath);
    for (const report of reports) {
      out.appendLine(formatMarketplaceReport(report));
      out.appendLine('');
      totalSynced++;
      if (report.mode === 'convert') {
        totalChanged += report.results.filter(r => r.status === 'converted' || r.status === 'updated').length;
      } else {
        totalChanged += report.results.filter(r => r.status === 'enabled' || r.status === 'updated').length;
      }
    }
    for (const m of missing) {
      totalMissing++;
      out.appendLine(`[Missing] ${m.name} (${m.mode}, ${m.dir}) — folder no longer exists on disk.`);
    }
  }

  refreshAll(onRefresh);

  const summary = [
    `Synced ${totalSynced} Claude marketplace${totalSynced === 1 ? '' : 's'}`,
    totalChanged ? `(${totalChanged} plugin${totalChanged === 1 ? '' : 's'} updated).` : '(all plugins up to date).',
    totalMissing ? `${totalMissing} missing folder${totalMissing === 1 ? '' : 's'}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const notify = totalMissing ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  const action = await notify(summary, 'Show Report');
  if (action === 'Show Report') out.show(true);
}
