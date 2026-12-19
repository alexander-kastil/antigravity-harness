import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { Asset, Field, fromFields, kindInfo, readMarkdown, writeMarkdown, toFields, ScopeView } from './harness';
import { findAsset, scanScopes } from './providers';
import { listSessionsAsync, readSession } from './sessions/antigravity';
import { searchCatalog } from './skills-catalog';
import type { Detail, ListLimits, Page, PanelAsk, Pending, ToHost, ToWebview } from './shared/messages';

export type { Detail, Page } from './shared/messages';

/** The answer a confirm card sends back: the choice and what the card held when the owner pressed the button. */
export interface PanelAnswer {
  choice: 'ok' | 'alt' | 'cancel';
  text?: string;
  picked?: string[];
  values?: Record<string, string>;
  remember?: boolean;
}

/** The list limits the webview shows; the antigravityHarness.lists.* settings are not built yet, so these are the defaults. */
export function listLimits(): ListLimits {
  const cfg = vscode.workspace.getConfiguration('antigravityHarness');
  return { sessions: cfg.get<number>('lists.sessions', 10), recentRepos: cfg.get<number>('lists.recentRepos', 10) };
}

/** The detail the webview shows for one asset: its frontmatter as fields and its body. */
export function detailOf(asset: Asset): Detail {
  const info = kindInfo(asset.kind);
  if (!info.markdown) return { asset, mode: asset.kind === 'mcp' ? 'mcp' : asset.kind === 'plugin' ? 'plugin' : 'code', fields: [], knownFields: info.fields, body: '' };
  const doc = readMarkdown(asset.file);
  return { asset, mode: 'markdown', fields: toFields(doc.data), knownFields: info.fields, body: doc.body };
}

export class HarnessPanel {
  private static current: HarnessPanel | undefined;
  private asks = new Map<string, (answer: PanelAnswer) => void>();
  private selected: string | undefined;

  /** Opens the panel, or reveals it and selects `id` when it is already open. */
  static show(context: vscode.ExtensionContext, id?: string): void {
    if (HarnessPanel.current) {
      HarnessPanel.current.panel.reveal();
      if (id) HarnessPanel.current.select(id);
      return;
    }
    const panel = vscode.window.createWebviewPanel('antigravityHarness.panel', 'Antigravity Harness', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media'), vscode.Uri.joinPath(context.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist')],
    });
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'harness-tab.svg');
    HarnessPanel.current = new HarnessPanel(context, panel, id);
  }

  /** Sends the scanned views to the open panel. */
  static update(): void {
    HarnessPanel.current?.postState();
  }

  static post(message: ToWebview): void {
    HarnessPanel.current?.post(message);
  }

  /** Whether the panel is open. */
  static isOpen(): boolean {
    return !!HarnessPanel.current;
  }

  /** Asks in the open panel and waits for the owner's button; undefined when no panel is open, so the caller uses its own dialog. */
  static ask(ask: Omit<PanelAsk, 'kind' | 'token'>): Promise<'ok' | 'alt' | 'cancel'> | undefined {
    return HarnessPanel.askFull(ask)?.then(a => a.choice);
  }

  /** Like `ask`, with what the card's input and choices held when the owner pressed the button. */
  static askFull(ask: Omit<PanelAsk, 'kind' | 'token'>): Promise<PanelAnswer> | undefined {
    const panel = HarnessPanel.current;
    if (!panel) return undefined;
    const token = crypto.randomBytes(8).toString('hex');
    return new Promise(resolve => {
      panel.asks.set(token, answer => {
        panel.asks.delete(token);
        resolve(answer);
      });
      panel.post({ type: 'confirm', ask: { kind: 'panel', token, ...ask } });
    });
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
    initial?: string
  ) {
    this.selected = initial;
    panel.webview.html = this.html();
    panel.onDidDispose(() => {
      HarnessPanel.current = undefined;
      // A question still open is cancelled, so the command that waits on it cleans up.
      [...this.asks.values()].forEach(answer => answer({ choice: 'cancel' }));
    });
    panel.onDidChangeViewState(e => e.webviewPanel.visible && this.postState());
    panel.webview.onDidReceiveMessage((m: ToHost) => void this.dispatch(m).catch(err => void vscode.window.showErrorMessage(String(err?.message ?? err))));
  }

  private select(id: string): void {
    this.selected = id;
    this.post({ type: 'detail', detail: this.detail(id), external: true });
  }

  private detail(id: string): Detail | undefined {
    const asset = findAsset(id);
    return asset ? detailOf(asset) : undefined;
  }

  private postState(): void {
    const views: ScopeView[] = scanScopes();
    this.post({ type: 'state', views, lists: listLimits() });
    if (this.selected) this.post({ type: 'detail', detail: this.detail(this.selected), external: true });
  }

  private post(message: ToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  private async dispatch(m: ToHost): Promise<void> {
    switch (m.type) {
      case 'ready':
        this.postState();
        return;
      case 'select':
        if (m.id) this.select(m.id);
        return;
      case 'save':
        return this.save(m.pending);
      case 'command':
        // Every webview command is a registered extension command; it gets the id, kind and scope the webview sent.
        await vscode.commands.executeCommand(`antigravityHarness.${m.command}`, { id: m.id, kind: m.kind, scope: m.scope, rel: m.rel });
        return;
      case 'sessions': {
        const list = await listSessionsAsync();
        this.post({ type: 'sessions', scope: m.scope, list });
        return;
      }
      case 'session': {
        const summary = (await listSessionsAsync()).find(s => s.id === m.id);
        const data = summary ? await readSession(summary) : undefined;
        this.post({ type: 'session', scope: m.scope, id: m.id, data });
        return;
      }
      case 'openAt': {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(m.file));
        const editor = await vscode.window.showTextDocument(doc);
        if (m.line) editor.revealRange(new vscode.Range(m.line - 1, 0, m.line - 1, 0), vscode.TextEditorRevealType.InCenter);
        return;
      }
      case 'answer':
        this.asks.get(m.token)?.({ choice: m.choice, text: m.text, picked: m.picked, values: m.values, remember: m.remember });
        return;
      case 'skillsCatalogSearch':
        this.post({ type: 'skillsCatalog', result: await searchCatalog(m.query) });
        return;
      case 'skillsCatalogInstall':
        await vscode.commands.executeCommand('antigravityHarness.addSkillFromUrl', m.address);
        return;
    }
  }

  /** Writes the fields and body of a markdown asset; anything else is read-only. */
  private save(pending: Pending): void {
    const asset = findAsset(pending.id);
    if (!asset || !kindInfo(asset.kind).markdown) return;
    const fields: Field[] = pending.fields;
    writeMarkdown(asset.file, fromFields(fields), pending.body);
    this.post({ type: 'detail', detail: this.detail(pending.id), saved: true });
    this.postState();
  }

  private html(): string {
    const webview = this.panel.webview;
    const nonce = crypto.randomBytes(16).toString('base64');
    const media = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', f));
    const codicons = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.css'));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; font-src ${webview.cspSource}; img-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${codicons}">
<link rel="stylesheet" href="${media('panel.css')}">
<title>Antigravity Harness</title>
</head>
<body data-logo="${media('harness-tab.svg')}">
<div id="app"></div>
<script nonce="${nonce}" src="${media('panel.js')}"></script>
</body>
</html>`;
  }
}
