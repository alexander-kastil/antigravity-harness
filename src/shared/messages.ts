// The message contract between the extension host (src/panel.ts) and the webview (src/webview). Both sides
// compile against these types, so a renamed field fails the build instead of leaving a blank panel.
import type { Asset, Category, Field, ScopeView } from '../harness';
import type { SessionSummary } from '../sessions/antigravity';
import type { CatalogResult } from '../skills-catalog';

/** Lines of a skill's detail the webview shows; the detail of one asset as the host read it. */
export interface Detail {
  asset: Asset;
  mode: 'markdown' | 'code' | 'settings' | 'json' | 'plugin' | 'mcp';
  fields: Field[];
  knownFields: string[];
  body: string;
}

/** Unsaved edits the webview hands over with a save or a navigation. */
export interface Pending {
  id: string;
  fields: Field[];
  body: string;
}

/** How many rows a list shows before its "show all" control, from the antigravityHarness.lists.* settings. */
export interface ListLimits {
  sessions: number;
  recentRepos: number;
}

export type Page = { page?: string; repo?: string; dir?: string; session?: string };

/**
 * A confirm card the panel shows under its button, in place of a modal. `alt` adds a second choice beside the primary one.
 */
export interface PanelAsk {
  kind: 'panel';
  token: string;
  key?: string;
  title: string;
  sub: string;
  facts: string[];
  action: string;
  alt?: string;
  /** A codicon name for the card's badge. */
  glyph?: string;
  danger?: boolean;
  /** A text field above the buttons; the typed text comes back in the answer. `error` is shown under it when an earlier answer was refused. */
  input?: { label: string; placeholder?: string; value?: string; error?: string };
  /** A list to pick from; the ids picked come back in the answer. A disabled row says in `note` why it cannot be picked. */
  choices?: { id: string; label: string; note?: string; disabled?: boolean }[];
  /** Several choices can be picked; the primary button waits for at least one. */
  multi?: boolean;
  /** Named inputs above the buttons, a secret one masked; the values come back in the answer's `values`. `fieldsError` is shown under them. */
  fields?: { name: string; label: string; secret?: boolean }[];
  fieldsError?: string;
  /** Every fact is listed, in a scrolling list, instead of the first ten. */
  scroll?: boolean;
}

/** The owner's answer on a confirm card: the choice, the typed text and whether to skip the card from now on. */
export interface Answer {
  confirmed?: boolean;
  remember?: boolean;
}

export type Confirm = PanelAsk;

/** Messages the webview sends to the host. */
export type ToHost =
  | { type: 'ready' }
  | { type: 'select'; id?: string; pending?: Pending; view?: boolean }
  | { type: 'save'; pending: Pending }
  | { type: 'command'; command: string; id?: string; kind?: string; scope?: string; rel?: string }
  | { type: 'sessions'; scope: string }
  | { type: 'session'; scope: string; id: string }
  | { type: 'openAt'; file: string; line?: number }
  | { type: 'answer'; token: string; choice: 'ok' | 'alt' | 'cancel'; text?: string; picked?: string[]; values?: Record<string, string>; remember?: boolean }
  | { type: 'skillsCatalogSearch'; query: string }
  | { type: 'skillsCatalogInstall'; address: string; anchor: string };

/** Messages the host sends to the webview. */
export type ToWebview =
  | { type: 'state'; views: ScopeView[]; lists?: ListLimits; categories?: Category[] }
  | { type: 'detail'; detail?: Detail; external?: boolean; /** Sent after a save was written: the page returns to view mode. */ saved?: boolean }
  | { type: 'sessions'; scope: string; list: SessionSummary[] }
  | { type: 'session'; scope: string; id: string; data: unknown }
  | { type: 'confirm'; ask: Confirm }
  | { type: 'skillsCatalog'; result: CatalogResult };
