// @ts-nocheck
// A kind page: every item of one kind in every scope, in one table. A creatable kind carries a New button.
import { categoryOf, command, isDirty, save, select, state } from './core';
import { cmd, el, pageHead, plural } from './dom';
import { render } from './main';
import { emptyLine } from './pages';
import { gridTable } from './tables';

/** The items of one kind in every scope, each with the scope it is in. */
export const kindEntries = (kind, all = false) => state.views.flatMap(v => (v.categories.find(c => c.kind === kind)?.items ?? []).map(a => ({ a, v })));

/** Opens the page of one kind; an unsaved edit is saved first. */
export function showKind(kind) {
  if (isDirty()) save();
  state.page = 'kind';
  state.kindPage = kind;
  state.detail = undefined;
  state.draft = undefined;
  render();
}

const COLUMNS = [
  { head: 'Name', track: 'minmax(160px, 1fr)', cls: 'at-name', cell: r => r.a.name, title: r => r.a.file },
  { head: 'Scope', track: 'minmax(90px, 140px)', muted: true, cell: r => r.v.label, title: r => r.v.path },
  { head: 'Description', track: 'minmax(200px, 3fr)', muted: true, low: true, cell: r => r.a.description || '', title: r => r.a.description || '' },
];

export function renderKindPage() {
  const kind = state.kindPage || 'instructions';
  const cat = categoryOf(kind);
  const label = cat ? cat.label : kind;
  const entries = kindEntries(kind);
  const tools = cat?.creatable ? [cmd('add', 'New', `Create a new ${label.replace(/s$/, '').toLowerCase()}`, () => command('new', { kind }))] : [];
  const rows = entries.map(({ a, v }) => ({ a, v, open: () => select(a.id), rowTitle: a.file }));
  return el(
    'section',
    { className: 'main' },
    pageHead(cat?.icon ?? 'file', label, plural(entries.length, label.replace(/s$/, '').toLowerCase()), ...tools),
    el('div', { className: 'main-body' }, rows.length ? gridTable(COLUMNS, rows, label) : emptyLine(`No ${label.toLowerCase()} yet.`))
  );
}
