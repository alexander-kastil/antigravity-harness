// @ts-nocheck
// The webview's one state object and the helpers every page shares: the host channel, selection, saving and labels.
import { saved, vscode } from './bridge';
import type { State } from './state';

export { saved, vscode };

export const state: State = {
  views: [],
  lists: { sessions: 10, recentRepos: 10 },
  openRepos: new Set(saved.openRepos || []),
  detail: undefined,
  repo: undefined,
  draft: undefined,
  filter: saved.filter || '',
  expanded: new Set(saved.expanded || []),
  listViews: saved.listViews || {},
  foldedGroups: new Set(saved.foldedGroups || []),
  navRail: false,
  checks: {},
  standard: undefined,
  page: undefined,
  sessions: {},
  allSessions: new Set(),
  session: undefined,
  sessionsPage: undefined,
  sessionView: saved.sessionView || 'timeline',
  detailMode: saved.detailMode || 'view',
  detailTabs: saved.detailTabs || {},
  history: [],
  kindPage: 'instructions',
};

export const app = document.getElementById('app') as HTMLElement;

export const persist = () =>
  vscode.setState({
    filter: state.filter,
    expanded: [...state.expanded],
    openRepos: [...state.openRepos],
    listViews: state.listViews,
    foldedGroups: [...state.foldedGroups],
    sessionView: state.sessionView,
    detailMode: state.detailMode,
    detailTabs: state.detailTabs,
  });

/** An item's name as the lists show it. */
export const labelOf = a => a.name;

export const categoryOf = kind => (state.views[0] ? state.views[0].categories.find(c => c.kind === kind) : undefined);

export const viewOf = id => state.views.find(v => v.id === id);

export const singular = cat => cat.label.replace(/s$/, '');

export const kindLabel = kind => (categoryOf(kind) ? singular(categoryOf(kind)) : kind);

export const metaOf = a => a.meta || {};

export const total = view => view.categories.reduce((n, c) => n + c.items.length, 0);

export const isDirty = () => !!(state.draft && state.detail && JSON.stringify({ fields: state.draft.fields, body: state.draft.body }) !== JSON.stringify({ fields: state.detail.fields, body: state.detail.body }));

export const pending = () => (isDirty() ? { id: state.detail.asset.id, fields: state.draft.fields, body: state.draft.body } : undefined);

/** Opens an item in the page: the host reads it and sends its detail back. */
export const select = id => {
  if (state.detail && state.detail.asset.id === id) return;
  state.history = [];
  vscode.postMessage({ type: 'select', id, pending: pending() });
};

/** Runs a harness command for an item or a scope. */
export const command = (cmd, extra) => vscode.postMessage(Object.assign({ type: 'command', command: cmd }, extra));

/** Writes the unsaved edits through the host. */
export const save = () => {
  if (isDirty()) vscode.postMessage({ type: 'save', pending: pending() });
};

export const openAt = (file, line) => vscode.postMessage({ type: 'openAt', file, line });

// Agent colors: the eight names, or a CSS color drawn as itself.
export const AGENT_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'];

/** A color code the picker accepts and the file keeps: #rgb or #rrggbb. */
export const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

// A color that is not one of the eight names is drawn as itself: one rule per value in a constructed style sheet, because the
// page's CSP allows no inline style.
let customSheet;
const customDone = new Set();

/** The class that paints an agent's color: `ac-<name>` for the eight, `ac-x-<value>` for any other color; '' when it is no color. */
export const agentColorClass = value => {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!v) return '';
  if (AGENT_COLORS.includes(v)) return `ac-${v}`;
  if (!HEX_COLOR.test(v) && !(/^[a-z]+$/.test(v) && CSS.supports('color', v))) return '';
  const cls = `ac-x-${v.replace('#', 'h')}`;
  if (!customDone.has(cls)) {
    customDone.add(cls);
    if (!customSheet) {
      customSheet = new CSSStyleSheet();
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, customSheet];
    }
    customSheet.insertRule(`.tl .${cls}, .swatch.${cls} { --tone: ${v}; fill: ${v}; stroke: ${v}; background: ${v}; }`, customSheet.cssRules.length);
  }
  return cls;
};
