// @ts-nocheck
// The Sessions page: the transcripts of the agy conversations folder, newest first. A row opens the session's steps.
import { state, vscode } from './core';
import { el, fmtDate, iconBtn, pageHead, plural } from './dom';
import { render } from './main';
import { emptyLine } from './pages';
import { gridTable } from './tables';

/** Opens the Sessions page and asks the host for the list. */
export function showSessions() {
  state.page = 'sessions';
  state.detail = undefined;
  state.draft = undefined;
  state.sessionsPage = undefined;
  vscode.postMessage({ type: 'sessions', scope: 'global' });
  render();
}

/** Opens one session's steps and asks the host for them. */
export function showSession(scope, id) {
  state.page = 'session';
  state.detail = undefined;
  state.draft = undefined;
  state.session = { scope, id, data: undefined };
  vscode.postMessage({ type: 'session', scope, id });
  render();
}

const COLUMNS = [
  { head: 'Title', track: 'minmax(200px, 3fr)', cls: 'at-name', cell: s => s.title, title: s => s.title },
  { head: 'Steps', track: 'minmax(64px, 80px)', num: true, cell: s => String(s.steps) },
  { head: 'Last step', track: 'minmax(120px, 160px)', muted: true, cell: s => (s.end ? fmtDate(s.end) : '-') },
];

export function renderSessionsPage() {
  const list = state.sessionsPage?.list;
  const rows = (list ?? []).map(s => ({ ...s, open: () => showSession('global', s.id), rowTitle: s.file }));
  const sub = list ? plural(list.length, 'session') : 'Reading the sessions...';
  return el(
    'section',
    { className: 'main' },
    pageHead('history', 'Sessions', sub, iconBtn('refresh', 'Refresh', showSessions)),
    el('div', { className: 'main-body' }, !list ? emptyLine('Reading the sessions...') : rows.length ? gridTable(COLUMNS, rows, 'Sessions') : emptyLine('No sessions yet.'))
  );
}
