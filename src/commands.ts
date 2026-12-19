import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Asset, Kind, kindInfo, validateName } from './harness';
import { PROVIDERS, findAsset, scanAll, scopeOf, scopes } from './providers';
import { HarnessPanel } from './panel';

/** What a command gets: an asset id from the tree or the panel, a tree node, or an object carrying the id, kind and scope. */
export type CommandArg =
  | string
  | { id?: string; kind?: string; scope?: string; rel?: string; asset?: { id: string }; category?: { kind: string } }
  | undefined;

const idOf = (arg: CommandArg): string | undefined => (typeof arg === 'string' ? arg : arg?.id ?? arg?.asset?.id);

/** The asset a command acts on, or a message when it does not exist. */
function assetOf(arg: CommandArg): Asset | undefined {
  const id = idOf(arg);
  return id ? findAsset(id) : undefined;
}

/** Asks for a name in an input box, checked with the name rule. */
async function askName(prompt: string, value: string): Promise<string | undefined> {
  const name = await vscode.window.showInputBox({
    prompt,
    value,
    validateInput: v => validateName(v.trim()),
  });
  return name?.trim() || undefined;
}

/** Asks in the open panel first, and in a dialog when no panel is open. */
async function confirmDanger(title: string, sub: string, action: string): Promise<boolean> {
  // The card points at the button the owner pressed (key `click`), so it opens under that button in the panel.
  const panelAnswer = HarnessPanel.ask({ key: 'click', title, sub, facts: [], action, danger: true });
  if (panelAnswer) return (await panelAnswer) === 'ok';
  return (await vscode.window.showWarningMessage(title, { modal: true, detail: sub }, action)) === action;
}

/** The path of the item renamed or copied to `name`: a folder for a skill, a file with the same extension otherwise. */
function targetOf(asset: Asset, name: string): string {
  if (asset.dir) return path.join(path.dirname(asset.dir), name);
  return path.join(path.dirname(asset.file), name + path.extname(asset.file));
}

/** Refreshes the panel and the tree after any change on disk. */
export function refreshAll(onRefresh: () => void): void {
  HarnessPanel.update();
  onRefresh();
}

export function registerAssetCommands(context: vscode.ExtensionContext, onRefresh: () => void): void {
  const reg = (name: string, fn: (arg?: CommandArg) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(`antigravityHarness.${name}`, async (arg?: CommandArg) => {
      try {
        await fn(arg);
      } catch (err) {
        void vscode.window.showErrorMessage(String((err as Error)?.message ?? err));
      }
    }));

  reg('refresh', () => refreshAll(onRefresh));

  reg('open', arg => {
    const id = idOf(arg);
    if (id) return HarnessPanel.show(context, id);
    return HarnessPanel.show(context);
  });

  reg('new', async arg => {
    const kind = (typeof arg === 'string' ? arg : arg?.kind ?? arg?.category?.kind) as Kind | undefined;
    if (!kind) return;
    const provider = PROVIDERS.find(p => p.kinds.includes(kind) && p.create);
    if (!provider?.create) throw new Error(`${kindInfo(kind).label} cannot be created.`);
    const scope = (typeof arg === 'object' && arg?.scope ? scopes().find(s => s.id === arg.scope) : undefined) ?? scopes()[0];
    const name = await askName(`New ${kindInfo(kind).label.replace(/s$/, '')} name`, '');
    if (!name) return;
    const file = provider.create(scope, kind, name);
    refreshAll(onRefresh);
    HarnessPanel.show(context, file);
  });

  reg('rename', async arg => {
    const asset = assetOf(arg);
    if (!asset) return;
    const scope = scopeOf(asset);
    if (scope?.readOnly) throw new Error(`${asset.name} is read-only.`);
    const name = await askName('New name', asset.name);
    if (!name || name === asset.name) return;
    const target = targetOf(asset, name);
    if (fs.existsSync(target)) throw new Error(`${name} already exists.`);
    fs.renameSync(asset.dir ?? asset.file, target);
    refreshAll(onRefresh);
  });

  reg('duplicate', async arg => {
    const asset = assetOf(arg);
    if (!asset) return;
    const name = await askName('Name of the copy', `${asset.name}-copy`);
    if (!name) return;
    const target = targetOf(asset, name);
    if (fs.existsSync(target)) throw new Error(`${name} already exists.`);
    fs.cpSync(asset.dir ?? asset.file, target, { recursive: true });
    refreshAll(onRefresh);
  });

  reg('delete', async arg => {
    const asset = assetOf(arg);
    if (!asset) return;
    const scope = scopeOf(asset);
    if (scope?.readOnly) throw new Error(`${asset.name} is read-only.`);
    if (!(await confirmDanger(`Delete ${asset.name}?`, asset.file, 'Delete'))) return;
    fs.rmSync(asset.dir ?? asset.file, { recursive: true, force: true });
    refreshAll(onRefresh);
  });

  reg('reveal', arg => {
    const asset = assetOf(arg);
    if (asset) void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(asset.file));
  });

  reg('compare', async arg => {
    const asset = assetOf(arg);
    if (!asset) return;
    const picks = scanAll()
      .filter(({ scope }) => scope.id !== asset.scope)
      .map(({ scope, assets }) => ({ label: scope.label, description: scope.root, copy: assets.find(a => a.kind === asset.kind && a.name === asset.name) }))
      .filter(p => p.copy);
    if (!picks.length) throw new Error(`No other copy of ${asset.name} to compare with.`);
    const pick = picks.length === 1 ? picks[0] : await vscode.window.showQuickPick(picks, { placeHolder: `Compare ${asset.name} with the copy in` });
    if (!pick?.copy) return;
    void vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(asset.file), vscode.Uri.file(pick.copy.file), `${asset.name}: ${pick.label}`);
  });
}
